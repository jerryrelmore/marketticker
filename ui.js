function verticalBox(properties) {
    // GNOME 48 added orientation; earlier versions use vertical.
    return new St.BoxLayout(Object.assign({}, properties, shellMajor >= 48 ? {orientation:Clutter.Orientation.VERTICAL} : {vertical:true}));
}
// Locate the outer dock container, outside the app icon list.
function findBottomDock(root, primaryIndex) {
    const candidates = [];
    function visit(actor, depth) {
        if (!actor || depth > 8) return;
        if (actor.name === 'dashtodockContainer') {
            const dash = actor.dash;
            const container = dash?._dashContainer || dash?._container;
            if ((actor._position === St.Side.BOTTOM || actor.has_style_class_name?.('bottom')) &&
                container && typeof container.insert_child_at_index === 'function')
                candidates.push({dock:actor, dash, container, monitor:actor.monitorIndex ?? actor._monitorIndex ?? actor._monitor?.index});
            return;
        }
        for (const child of actor.get_children?.() || []) visit(child, depth + 1);
    }
    visit(root,0);
    return candidates.find(c=>c.monitor===primaryIndex) || candidates.find(c=>c.dock.isMain) || candidates[0] || null;
}
class MarketTicker {
    constructor(settings, openPrefs, uuid) {
        this.settings = settings; this.openPrefs = openPrefs; this.uuid = uuid;
        this.dead = false; this.quotes = new Map(); this.errors = new Set(); this.index = 0;
        this.cancellable = new Gio.Cancellable();
        this.session = new Soup.Session({timeout: 15, user_agent: 'MarketTicker/0.2 (GNOME Shell)'});
        this.button = new PanelMenu.Button(0.5, 'MarketTicker', false);
        this.panel = new St.BoxLayout({style_class: 'mt-panel'});
        this.panelIcon = new St.Icon({icon_name:'view-statistics-symbolic', style_class:'system-status-icon mt-icon'});
        this.panelText = new St.Label({text:'Markets', y_align:Clutter.ActorAlign.CENTER});
        this.panelChange = new St.Label({text:'…', y_align:Clutter.ActorAlign.CENTER});
        this.panel.add_child(this.panelIcon); this.panel.add_child(this.panelText); this.panel.add_child(this.panelChange);
        this.button.add_child(this.panel);
        this.content = new PopupMenu.PopupMenuSection(); this.button.menu.addMenuItem(this.content);
        this.refreshItem = this.button.menu.addAction('Refresh quotes', () => this.refresh());
        this.button.menu.addAction('MarketTicker settings', () => this.openPrefs());
        this.button.menu.connect('open-state-changed', (_menu, open) => { if (open) this.renderMenu(); });
        Main.panel.addToStatusArea(this.uuid, this.button, 0, this.settings.get_string('panel-position'));
        this.symbols = parseSymbols(settings.get_string('symbols'));
        this.signal = settings.connect('changed', (_s, key) => this.settingsChanged(key));
        this.reconcileDock();
        this.dockTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 2, () => {
            this.reconcileDock(); return GLib.SOURCE_CONTINUE;
        });
        this.renderPanel(); this.renderMenu(); this.startTimers(); this.refresh();
    }
    reconcileDock() {
        if (this.dead) return;
        try {
            const target = this.settings.get_string('widget-location') === 'dock'
                ? findBottomDock(Main.uiGroup, Main.layoutManager.primaryIndex) : null;
            if (!target) { this.detachDock(); return; }
            const end = this.settings.get_string('dock-end');
            if (this.dockView && this.dockView.target.container === target.container &&
                this.dockView.end === end && this.dockView.button.get_parent() === target.container) return;
            this.detachDock();
            const button = new St.Button({style_class:'mt-dock-button', reactive:true, can_focus:true,
                track_hover:true, y_align:Clutter.ActorAlign.CENTER, accessible_name:'MarketTicker'});
            const box = verticalBox({style_class:'mt-dock-labels', y_align:Clutter.ActorAlign.CENTER});
            const name = new St.Label({text:'Markets', style_class:'mt-dock-name'});
            const change = new St.Label({text:'…', style_class:'mt-panel-change'});
            box.add_child(name); box.add_child(change); button.set_child(box);
            const menu = new PopupMenu.PopupMenu(button, 0.5, St.Side.BOTTOM);
            Main.uiGroup.add_child(menu.actor); menu.actor.hide();
            const manager = new PopupMenu.PopupMenuManager(button);
            const content = new PopupMenu.PopupMenuSection();
            const view = {button, menu, manager, content, name, change, target, end};
            this.dockView = view;
            button.connect('destroy', () => {
                if (this.dockView === view) this.detachDock(true);
            });
            manager.addMenu(menu);
            menu.addMenuItem(content);
            menu.addAction('Refresh quotes', () => this.refresh());
            menu.addAction('MarketTicker settings', () => this.openPrefs());
            button.connect('clicked', () => menu.toggle());
            menu.connect('open-state-changed', (_menu, open) => {
                if (this.dockView !== view) return;
                try { target.dash.emit(open ? 'menu-opened' : 'menu-closed'); } catch (_) {}
                if (open) this.renderMenu(content);
            });
            const rtl = Clutter.get_default_text_direction() === Clutter.TextDirection.RTL;
            const first = (end === 'left') !== rtl;
            target.container.insert_child_at_index(button, first ? 0 : target.container.get_n_children());
            this.button.menu.close();
            (this.button.container || this.button).hide();
            this.renderPanel(); this.renderMenu(content);
            this.dockError = null;
        } catch (e) {
            this.detachDock();
            if (this.dockError !== String(e)) {
                this.dockError = String(e); log('MarketTicker dock fallback: ' + e);
            }
        }
    }
    detachDock(sourceDestroyed = false) {
        const view = this.dockView;
        if (!view) return;
        this.dockView = null;
        try {
            const wasOpen = view.menu.isOpen;
            view.menu.close();
            if (wasOpen && !sourceDestroyed) {
                try { view.target.dash.emit('menu-closed'); } catch (_) {}
            }
            view.manager.removeMenu(view.menu);
        } catch (e) { log('MarketTicker popup cleanup: ' + e); }
        try { view.menu.destroy(); } catch (_) {}
        if (!sourceDestroyed) view.button.destroy();
        if (!this.dead) {
            (this.button.container || this.button).show();
            this.renderPanel(); this.renderMenu(this.content);
        }
    }
    startTimers() {
        this.stopTimers();
        this.refreshTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, this.settings.get_int('refresh-seconds'), () => { this.refresh(); return GLib.SOURCE_CONTINUE; });
        if (this.settings.get_boolean('rotate')) this.rotateTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, this.settings.get_int('rotate-seconds'), () => {
            if (!this.button.menu.isOpen && !this.dockView?.menu.isOpen) { this.index = (this.index + 1) % this.symbols.length; this.renderPanel(); }
            return GLib.SOURCE_CONTINUE;
        });
    }
    stopTimers() {
        for (const k of ['refreshTimer','rotateTimer']) { if (this[k]) GLib.source_remove(this[k]); this[k] = 0; }
    }
    settingsChanged(key) {
        if (this.dead) return;
        if (key === 'symbols') {
            this.symbols = parseSymbols(this.settings.get_string('symbols')); this.index = 0;
            for (const s of this.quotes.keys()) if (!this.symbols.includes(s)) this.quotes.delete(s);
            this.errors.clear();
            if (this.loading) this.pending = true; else this.refresh();
        } else if (key === 'widget-location' || key === 'dock-end') {
            this.reconcileDock();
        } else if (key === 'panel-position') {
            const box = Main.panel['_' + this.settings.get_string('panel-position') + 'Box'];
            const actor = this.button.container || this.button;
            if (box && actor.get_parent() !== box) { actor.get_parent()?.remove_child(actor); box.insert_child_at_index(actor, 0); }
        } else if (['rotate','rotate-seconds','refresh-seconds'].includes(key)) this.startTimers();
        this.renderPanel(); this.renderMenu();
    }
    async fetch(symbol) {
        const url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(symbol) + '?range=1d&interval=5m&includePrePost=false';
        const msg = Soup.Message.new('GET', url);
        if (this.session.send_and_read_async) {
            return new Promise((resolve, reject) => {
                this.session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, this.cancellable, (session, result) => {
                    try {
                        const bytes = session.send_and_read_finish(result);
                        if (msg.get_status() !== 200) throw new Error('HTTP ' + msg.get_status());
                        resolve(parseQuote(symbol, JSON.parse(decodeBytes(bytes.get_data()))));
                    } catch (e) { reject(e); }
                });
            });
        }
        return new Promise((resolve, reject) => {
            this.session.queue_message(msg, (_session, message) => {
                try {
                    if (message.status_code !== 200) throw new Error('HTTP ' + message.status_code);
                    const data = message.response_body.data;
                    resolve(parseQuote(symbol, JSON.parse(typeof data === 'string' ? data : decodeBytes(data))));
                } catch (e) { reject(e); }
            });
        });
    }
    async refresh() {
        if (this.dead || this.loading) return;
        this.loading = true; this.renderMenu();
        const symbols = this.symbols.slice();
        // Small batches avoid flooding the quote provider.
        for (let i = 0; i < symbols.length && !this.dead; i += 3) {
            await Promise.all(symbols.slice(i,i+3).map(async symbol => {
                try {
                    const quote = await this.fetch(symbol);
                    if (!this.dead && this.symbols.includes(symbol)) { this.quotes.set(symbol, quote); this.errors.delete(symbol); }
                } catch (e) {
                    if (!this.dead && this.symbols.includes(symbol)) { this.errors.add(symbol); }
                }
            }));
            if (!this.dead) this.renderPanel();
        }
        if (this.dead) return;
        this.loading = false; this.renderPanel(); this.renderMenu();
        if (this.pending) { this.pending = false; this.refresh(); }
    }
    renderPanel() {
        const symbol = this.symbols[this.index] || this.symbols[0];
        const q = this.quotes.get(symbol);
        this.panelText.text = nameFor(symbol) + (q && this.settings.get_boolean('show-price') ? '  ' + number(q.price) : '');
        this.panelChange.text = q ? (q.percent > 0 ? '▲ ' : q.percent < 0 ? '▼ ' : '– ') + percent(q.percent) + (this.errors.has(symbol) ? ' *' : '') : (this.errors.has(symbol) ? 'N/A' : '…');
        this.panelChange.style_class = 'mt-panel-change mt-' + (q ? direction(q.percent) : 'flat');
        this.button.accessible_name = this.panelText.text + ' ' + this.panelChange.text;
        if (this.dockView) {
            this.dockView.name.text = this.panelText.text;
            this.dockView.change.text = this.panelChange.text;
            this.dockView.change.style_class = this.panelChange.style_class;
            this.dockView.button.accessible_name = this.button.accessible_name;
        }
    }
    label(text, style) { return new St.Label({text, style_class:style, y_align:Clutter.ActorAlign.CENTER}); }
    spark(q) {
        const area = new St.DrawingArea({style_class:'mt-spark', reactive:false});
        area.connect('repaint', actor => {
            const cr = actor.get_context();
            try {
                const [w,h] = actor.get_surface_size(), data = q.points;
                if (data.length < 2 || w < 8 || h < 8) return;
                const min = Math.min(...data), max = Math.max(...data), span = max - min;
                const pad = 3, x = i => pad + i * (w - 2*pad)/(data.length-1), y = n => span ? h-pad-(n-min)*(h-2*pad)/span : h/2;
                const rgb = q.percent > 0 ? [0.18,0.74,0.43] : q.percent < 0 ? [0.94,0.32,0.36] : [0.65,0.65,0.65];
                cr.setSourceRGBA(...rgb, 0.13); cr.moveTo(x(0),h-pad); data.forEach((n,i)=>cr.lineTo(x(i),y(n))); cr.lineTo(x(data.length-1),h-pad); cr.closePath(); cr.fill();
                cr.setSourceRGBA(...rgb,1); cr.setLineWidth(1.8); cr.moveTo(x(0),y(data[0])); data.slice(1).forEach((n,i)=>cr.lineTo(x(i+1),y(n))); cr.stroke();
            } finally { cr.$dispose(); }
        });
        return area;
    }
    renderMenu(content = this.dockView?.content || this.content) {
        if (this.dead) return;
        content.removeAll();
        const item = new PopupMenu.PopupBaseMenuItem({reactive:false, can_focus:false});
        const body = verticalBox({ style_class:'mt-body', x_expand:true});
        item.add_child(body); content.addMenuItem(item);
        body.add_child(this.label('Market watchlist','mt-title'));
        body.add_child(this.label('MARKETS  ·  INTRADAY','mt-subtitle'));
        const scroll = new St.ScrollView({style_class:'mt-scroll', x_expand:true, overlay_scrollbars:true});
        const cards = verticalBox({ style_class:'mt-cards', x_expand:true});
        if (typeof scroll.set_child === 'function') scroll.set_child(cards); else scroll.add_actor(cards);
        scroll.set_policy(St.PolicyType.NEVER, St.PolicyType.AUTOMATIC);
        body.add_child(scroll);
        for (const symbol of this.symbols) {
            const q = this.quotes.get(symbol), error = this.errors.has(symbol);
            const row = new St.BoxLayout({style_class:'mt-card', x_expand:true});
            const left = verticalBox({ x_expand:true, y_align:Clutter.ActorAlign.CENTER});
            left.add_child(this.label(nameFor(symbol),'mt-name'));
            left.add_child(this.label(symbol + (error && q ? ' · stale' : ''),'mt-subtitle'));
            row.add_child(left);
            if (q) row.add_child(this.spark(q));
            const right = verticalBox({ y_align:Clutter.ActorAlign.CENTER, x_align:Clutter.ActorAlign.END});
            const price = this.label(q ? number(q.price) + (q.currency ? ' ' + q.currency : '') : '—','mt-price'); price.x_align = Clutter.ActorAlign.END;
            const change = this.label(q ? percent(q.percent) : (error ? 'Unavailable' : 'Loading…'), 'mt-change mt-' + (q ? direction(q.percent) : 'flat')); change.x_align = Clutter.ActorAlign.END;
            right.add_child(price); right.add_child(change); row.add_child(right); cards.add_child(row);
        }
        const times = [...this.quotes.values()].filter(q=>this.symbols.includes(q.symbol) && q.time).map(q=>q.time);
        const stamp = times.length ? 'Latest trade: ' + new Date(Math.max(...times)*1000).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}) : 'No quotes received';
        body.add_child(this.label((this.loading ? 'Updating…' : stamp) + (this.errors.size ? ' · Some quotes unavailable' : ''),'mt-footer'));
        body.add_child(this.label('Yahoo Finance · Quotes may be delayed','mt-footer'));
    }
    destroy() {
        this.dead = true; if (this.dockTimer) GLib.source_remove(this.dockTimer); this.detachDock(); this.stopTimers(); this.settings.disconnect(this.signal); this.cancellable.cancel(); this.session.abort(); this.button.destroy(); this.quotes.clear();
    }
}
