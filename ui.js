function verticalBox(properties) {
    // GNOME 48 added orientation; earlier versions use vertical.
    return new St.BoxLayout(Object.assign({}, properties, shellMajor >= 48 ? {orientation:Clutter.Orientation.VERTICAL} : {vertical:true}));
}
// Locate the outer dock container, outside the app icon list.
function findBottomDocks(root) {
    const candidates = [];
    const seen = new Set();
    function visit(actor, depth) {
        if (!actor || depth > 8) return;
        if (actor.name === 'dashtodockContainer') {
            const dash = actor.dash;
            const container = dash?._dashContainer || dash?._container;
            if ((actor._position === St.Side.BOTTOM || actor.has_style_class_name?.('bottom')) &&
                container && typeof container.insert_child_at_index === 'function' && !seen.has(container)) {
                seen.add(container);
                candidates.push({dock:actor, dash, container, monitor:actor.monitorIndex ?? actor._monitorIndex ?? actor._monitor?.index});
            }
            return;
        }
        for (const child of actor.get_children?.() || []) visit(child, depth + 1);
    }
    visit(root,0);
    return candidates;
}
// Shared renderer for the popup and the translucent ticker background.
function drawSparkline(cr, w, h, q, opacity = 1, fill = true) {
    const data = q?.points;
    if (!data || data.length < 2 || w < 8 || h < 8) return false;
    const min = Math.min(...data), max = Math.max(...data), span = max - min;
    if (!Number.isFinite(min) || !Number.isFinite(max)) return false;
    const pad = 3;
    const x = i => pad + i * (w - 2*pad)/(data.length-1);
    const y = n => span ? h-pad-(n-min)*(h-2*pad)/span : h/2;
    const rgb = q.percent > 0 ? [0.18,0.74,0.43] : q.percent < 0 ? [0.94,0.32,0.36] : [0.65,0.65,0.65];
    if (fill) {
        cr.setSourceRGBA(...rgb, 0.13*opacity);
        cr.moveTo(x(0),h-pad);
        data.forEach((n,i)=>cr.lineTo(x(i),y(n)));
        cr.lineTo(x(data.length-1),h-pad); cr.closePath(); cr.fill();
    }
    cr.setSourceRGBA(...rgb,opacity);
    cr.setLineWidth(fill ? 1.8 : 2.0);
    cr.moveTo(x(0),y(data[0]));
    data.slice(1).forEach((n,i)=>cr.lineTo(x(i+1),y(n)));
    cr.stroke();
    return true;
}
// A passive drawing layer behind the foreground text. No fixed dimensions;
// the original labels still determine the preferred size of the ticker.
function tickerOverlay(foreground) {
    const actor = new St.Widget({layout_manager:new Clutter.BinLayout(),
        clip_to_allocation:true, reactive:false, y_align:Clutter.ActorAlign.CENTER});
    const area = new St.DrawingArea({reactive:false, x_expand:true, y_expand:true,
        x_align:Clutter.ActorAlign.FILL, y_align:Clutter.ActorAlign.FILL});
    const state = {actor, area, quote:null, opacity:0};
    area.connect('repaint', a => {
        const cr = a.get_context();
        try {
            const [w,h] = a.get_surface_size();
            drawSparkline(cr,w,h,state.quote,state.opacity,false);
        } finally { cr.$dispose(); }
    });
    area.hide();
    actor.add_child(area);
    actor.add_child(foreground);
    return state;
}
function updateTickerOverlay(state, quote, enabled, opacity) {
    const show = enabled && !!quote && quote.points.length >= 2;
    const changed = state.quote !== quote || state.opacity !== opacity;
    state.quote = quote;
    state.opacity = opacity;
    if (show) {
        const wasVisible = state.area.visible;
        state.area.show();
        if (changed || !wasVisible) state.area.queue_repaint();
    } else {
        state.area.hide();
    }
}
class MarketTicker {
    constructor(settings, openPrefs, uuid) {
        this.settings = settings; this.openPrefs = openPrefs; this.uuid = uuid;
        this.dead = false; this.quotes = new Map(); this.errors = new Set(); this.index = 0;
        this.dockViews = new Map();
        this.dockErrors = new Map();
        this.cancellable = new Gio.Cancellable();
        this.session = new Soup.Session({timeout: 15, user_agent: 'MarketTicker/0.2.2 (GNOME Shell)'});
        this.button = new PanelMenu.Button(0.5, 'MarketTicker', false);
        this.panel = new St.BoxLayout({style_class: 'mt-panel'});
        this.panelIcon = new St.Icon({icon_name:'view-statistics-symbolic', style_class:'system-status-icon mt-icon'});
        this.panelText = new St.Label({text:'Markets', y_align:Clutter.ActorAlign.CENTER});
        this.panelChange = new St.Label({text:'…', y_align:Clutter.ActorAlign.CENTER});
        this.panel.add_child(this.panelIcon); this.panel.add_child(this.panelText); this.panel.add_child(this.panelChange);
        this.panelOverlay = tickerOverlay(this.panel);
        this.button.add_child(this.panelOverlay.actor);
        this.content = new PopupMenu.PopupMenuSection(); this.button.menu.addMenuItem(this.content);
        this.refreshItem = this.button.menu.addAction('Refresh quotes', () => this.refresh());
        this.button.menu.addAction('MarketTicker settings', () => this.openPrefs());
        this.button.menu.connect('open-state-changed', (_menu, open) => { if (open) this.renderMenu(this.content); });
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
        let targets = [];
        try {
            if (this.settings.get_string('widget-location') === 'dock')
                targets = findBottomDocks(Main.uiGroup);
        } catch (e) {
            log('MarketTicker dock discovery: ' + e);
            return; // Keep working views during a transient discovery failure.
        }
        const end = this.settings.get_string('dock-end');
        const wanted = new Map(targets.map(target => [target.container, target]));
        // Remove only views that disappeared or need to change position.
        for (const [container, view] of this.dockViews) {
            const target = wanted.get(container);
            if (!target || target.dock !== view.target.dock || view.end !== end ||
                view.button.get_parent() !== container)
                this.detachDock(view);
        }
        for (const key of this.dockErrors.keys())
            if (!wanted.has(key)) this.dockErrors.delete(key);
        // One failed monitor must never remove a working ticker elsewhere.
        for (const target of targets) {
            if (this.dockViews.has(target.container)) continue;
            try {
                this.attachDock(target, end);
                this.dockErrors.delete(target.container);
            } catch (e) {
                const failed = this.dockViews.get(target.container);
                if (failed) this.detachDock(failed);
                if (this.dockErrors.get(target.container) !== String(e)) {
                    this.dockErrors.set(target.container, String(e));
                    log('MarketTicker dock fallback: ' + e);
                }
            }
        }
        this.syncPanelVisibility();
    }
    syncPanelVisibility() {
        if (this.dead) return;
        const actor = this.button.container || this.button;
        if (this.dockViews.size) {
            this.button.menu.close();
            actor.hide();
        } else {
            actor.show();
        }
    }
    attachDock(target, end) {
        const view = {target, end, button:null, menu:null, manager:null, content:null, name:null, change:null};
        this.dockViews.set(target.container, view);
        const button = view.button = new St.Button({style_class:'mt-dock-button', reactive:true, can_focus:true,
            track_hover:true, y_align:Clutter.ActorAlign.CENTER, accessible_name:'MarketTicker'});
        const box = verticalBox({style_class:'mt-dock-labels', y_align:Clutter.ActorAlign.CENTER});
        const name = view.name = new St.Label({text:'Markets', style_class:'mt-dock-name'});
        const change = view.change = new St.Label({text:'…', style_class:'mt-panel-change'});
        box.add_child(name); box.add_child(change);
        view.overlay = tickerOverlay(box);
        button.set_child(view.overlay.actor);
        const menu = view.menu = new PopupMenu.PopupMenu(button, 0.5, St.Side.BOTTOM);
        Main.uiGroup.add_child(menu.actor); menu.actor.hide();
        const manager = view.manager = new PopupMenu.PopupMenuManager(button);
        const content = view.content = new PopupMenu.PopupMenuSection();
        button.connect('destroy', () => {
            if (this.dockViews.get(target.container) === view) {
                this.detachDock(view, true);
                this.syncPanelVisibility();
            }
        });
        manager.addMenu(menu);
        menu.addMenuItem(content);
        menu.addAction('Refresh quotes', () => this.refresh());
        menu.addAction('MarketTicker settings', () => this.openPrefs());
        button.connect('clicked', () => menu.toggle());
        menu.connect('open-state-changed', (_menu, open) => {
            if (this.dockViews.get(target.container) !== view) return;
            if (open) {
                for (const other of this.dockViews.values())
                    if (other !== view && other.menu?.isOpen) other.menu.close();
                this.renderMenu(content);
            }
            try { target.dash.emit(open ? 'menu-opened' : 'menu-closed'); } catch (_) {}
        });
        const rtl = Clutter.get_default_text_direction() === Clutter.TextDirection.RTL;
        const first = (end === 'left') !== rtl;
        target.container.insert_child_at_index(button, first ? 0 : target.container.get_n_children());
        this.renderDockView(view);
    }
    detachDock(view, sourceDestroyed = false) {
        if (this.dockViews.get(view.target.container) !== view) return;
        this.dockViews.delete(view.target.container);
        const wasOpen = view.menu?.isOpen;
        try { view.menu?.close(); } catch (_) {}
        if (wasOpen && !sourceDestroyed) {
            try { view.target.dash.emit('menu-closed'); } catch (_) {}
        }
        try { if (view.menu) view.manager?.removeMenu(view.menu); } catch (_) {}
        try { view.menu?.destroy(); } catch (_) {}
        try { if (!sourceDestroyed) view.button?.destroy(); } catch (_) {}
    }
    anyDockMenuOpen() {
        return [...this.dockViews.values()].some(view => view.menu?.isOpen);
    }
    renderDockView(view) {
        view.name.text = this.panelText.text;
        view.change.text = this.panelChange.text;
        view.change.style_class = this.panelChange.style_class;
        view.button.accessible_name = this.button.accessible_name;
        this.updateBackground(view.overlay);
    }
    updateBackground(overlay) {
        const symbol = this.symbols[this.index] || this.symbols[0];
        updateTickerOverlay(overlay, this.quotes.get(symbol),
            this.settings.get_boolean('show-background-chart'),
            this.settings.get_int('background-chart-opacity') / 100);
    }
    startTimers() {
        this.stopTimers();
        this.refreshTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, this.settings.get_int('refresh-seconds'), () => { this.refresh(); return GLib.SOURCE_CONTINUE; });
        if (this.settings.get_boolean('rotate')) this.rotateTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, this.settings.get_int('rotate-seconds'), () => {
            if (!this.button.menu.isOpen && !this.anyDockMenuOpen()) { this.index = (this.index + 1) % this.symbols.length; this.renderPanel(); }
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
        this.updateBackground(this.panelOverlay);
        for (const view of this.dockViews.values()) this.renderDockView(view);
    }
    label(text, style) { return new St.Label({text, style_class:style, y_align:Clutter.ActorAlign.CENTER}); }
    spark(q) {
        const area = new St.DrawingArea({style_class:'mt-spark', reactive:false});
        area.connect('repaint', actor => {
            const cr = actor.get_context();
            try {
                const [w,h] = actor.get_surface_size();
                drawSparkline(cr,w,h,q);
            } finally { cr.$dispose(); }
        });
        return area;
    }
    renderMenu(content = null) {
        if (this.dead) return;
        if (!content) {
            if (!this.dockViews.size || this.button.menu.isOpen) this.renderMenu(this.content);
            for (const view of this.dockViews.values())
                if (view.menu?.isOpen) this.renderMenu(view.content);
            return;
        }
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
        this.dead = true; if (this.dockTimer) GLib.source_remove(this.dockTimer); for (const view of [...this.dockViews.values()]) this.detachDock(view); this.dockErrors.clear(); this.stopTimers(); this.settings.disconnect(this.signal); this.cancellable.cancel(); this.session.abort(); this.button.destroy(); this.quotes.clear();
    }
}
