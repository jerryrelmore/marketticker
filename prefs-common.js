function buildPrefs(window, settings) {
    window.set_title('MarketTicker settings');
    window.set_default_size(620, 580);
    const page = new Adw.PreferencesPage({title:'MarketTicker', icon_name:'view-statistics-symbolic'});
    window.add(page);
    const watch = new Adw.PreferencesGroup({title:'Watchlist', description:'Enter up to 12 Yahoo Finance symbols, separated by spaces or commas. Examples: ^GSPC, ^DJI, ^IXIC, AAPL, MSFT, NVDA, BTC-USD.'});
    page.add(watch);
    const entryRow = new Adw.ActionRow({title:'Symbols', subtitle:'The first symbol is the default panel ticker.'});
    const entry = new Gtk.Entry({text:settings.get_string('symbols'), hexpand:true, valign:Gtk.Align.CENTER, width_chars:20});
    entryRow.add_suffix(entry); watch.add(entryRow);
    const applyRow = new Adw.ActionRow({title:'Apply watchlist', subtitle:'Quotes refresh immediately.'});
    const apply = new Gtk.Button({label:'Apply', valign:Gtk.Align.CENTER}); apply.add_css_class('suggested-action');
    const save = () => { const value = entry.get_text().trim(); if (value) settings.set_string('symbols', value); };
    apply.connect('clicked',save); entry.connect('activate',save); applyRow.add_suffix(apply); watch.add(applyRow);
    const panel = new Adw.PreferencesGroup({title:'Taskbar appearance'}); page.add(panel);
    function toggle(group, key, title, subtitle) {
        const row = new Adw.ActionRow({title,subtitle}); const control = new Gtk.Switch({valign:Gtk.Align.CENTER,active:settings.get_boolean(key)});
        control.connect('notify::active',()=>settings.set_boolean(key,control.active)); row.add_suffix(control); row.activatable_widget = control; group.add(row);
    }
    function spin(group,key,title,subtitle,min,max,step) {
        const row = new Adw.ActionRow({title,subtitle}); const control = Gtk.SpinButton.new_with_range(min,max,step); control.set_value(settings.get_int(key)); control.valign = Gtk.Align.CENTER;
        control.connect('value-changed',()=>settings.set_int(key,control.get_value_as_int())); row.add_suffix(control); group.add(row);
    }
    function choice(key, title, subtitle, values, labels) {
        const row = new Adw.ComboRow({title, subtitle, model:Gtk.StringList.new(labels),
            selected:Math.max(0,values.indexOf(settings.get_string(key)))});
        row.connect('notify::selected', () => { if (values[row.selected]) settings.set_string(key,values[row.selected]); });
        panel.add(row);
    }
    choice('widget-location','Widget location','Show on every available bottom dock; otherwise use the top panel.',
        ['dock','panel'],['Bottom dock','Top panel']);
    choice('dock-end','Dock end','Choose the left or right end of the bottom dock.',
        ['left','right'],['Left','Right']);
    const positions = ['left','center','right']; const position = new Adw.ComboRow({title:'Panel position',subtitle:'Choose where the ticker appears.',model:Gtk.StringList.new(['Left','Center','Right']),selected:Math.max(0,positions.indexOf(settings.get_string('panel-position')))});
    position.connect('notify::selected',()=>{ if (positions[position.selected]) settings.set_string('panel-position',positions[position.selected]); }); panel.add(position);
    toggle(panel,'show-background-chart','Background trend line','Show the current symbol’s intraday chart behind the ticker text.');
    spin(panel,'background-chart-opacity','Trend line opacity','Transparency of the background chart, in percent.',10,80,5);
    toggle(panel,'show-price','Display price','Show the price alongside the daily percentage change.');
    toggle(panel,'rotate','Rotate watchlist','Cycle through symbols automatically while the menu is closed.');
    spin(panel,'rotate-seconds','Rotation interval','Seconds between symbols.',5,120,1);
    const data = new Adw.PreferencesGroup({title:'Market data',description:'Uses the unofficial Yahoo Finance chart endpoint. No account or API key is required. Quotes may be delayed, unavailable or rate-limited. Configured symbols are sent to Yahoo when fetching data.'}); page.add(data);
    spin(data,'refresh-seconds','Refresh interval','Seconds between network refreshes.',60,3600,60);
}
