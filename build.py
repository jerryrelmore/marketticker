from pathlib import Path
import json, shutil, subprocess, zipfile
root=Path(__file__).resolve().parent
out=root/'dist'; out.mkdir(exist_ok=True)
for flavor,versions in [('legacy',list(range(42,45))),('modern',list(range(45,51)))]:
    path=root/'build'/flavor
    if path.exists(): shutil.rmtree(path)
    path.mkdir(parents=True,exist_ok=True)
    metadata={'uuid':'marketticker@local','name':'MarketTicker','description':'Windows-inspired market ticker and watchlist with intraday charts.','version':4,'shell-version':[str(v) for v in versions],'settings-schema':'org.gnome.shell.extensions.marketticker'}
    (path/'metadata.json').write_text(json.dumps(metadata,indent=2)+'\n')
    if flavor=='legacy':
        head="""const {St, Clutter, GLib, Gio, Soup} = imports.gi;
const Main = imports.ui.main;
const shellMajor = parseInt(imports.misc.config.PACKAGE_VERSION, 10);
const PanelMenu = imports.ui.panelMenu;
const PopupMenu = imports.ui.popupMenu;
const ExtensionUtils = imports.misc.extensionUtils;
const ByteArray = imports.byteArray;
function decodeBytes(data) { return ByteArray.toString(data); }
"""
        tail="""
let ticker = null;
function init() {}
function enable() { ticker = new MarketTicker(ExtensionUtils.getSettings(), () => ExtensionUtils.openPrefs(), 'marketticker@local'); }
function disable() { if (ticker) ticker.destroy(); ticker = null; }
"""
        ph="const {Gtk, Adw} = imports.gi;\nconst ExtensionUtils = imports.misc.extensionUtils;\n"
        pt="\nfunction init() {}\nfunction fillPreferencesWindow(window) { buildPrefs(window, ExtensionUtils.getSettings()); }\n"
    else:
        head="""import St from 'gi://St';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Soup from 'gi://Soup?version=3.0';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Config from 'resource:///org/gnome/shell/misc/config.js';
const shellMajor = parseInt(Config.PACKAGE_VERSION, 10);
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
function decodeBytes(data) { return new TextDecoder().decode(data); }
"""
        tail="""
export default class MarketTickerExtension extends Extension {
    enable() { this._ticker = new MarketTicker(this.getSettings(), () => this.openPreferences(), this.uuid); }
    disable() { if (this._ticker) this._ticker.destroy(); this._ticker = null; }
}
"""
        ph="import Gtk from 'gi://Gtk?version=4.0';\nimport Adw from 'gi://Adw?version=1';\nimport {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';\n"
        pt="\nexport default class MarketTickerPreferences extends ExtensionPreferences {\n    fillPreferencesWindow(window) { buildPrefs(window, this.getSettings()); }\n}\n"
    (path/'extension.js').write_text(head+(root/'core.js').read_text()+(root/'ui.js').read_text()+tail)
    (path/'prefs.js').write_text(ph+(root/'prefs-common.js').read_text()+pt)
    shutil.copy(root/'stylesheet.css',path)
    schemas=path/'schemas'; schemas.mkdir(exist_ok=True)
    shutil.copy(root/'org.gnome.shell.extensions.marketticker.gschema.xml',schemas)
    compiler=shutil.which('glib-compile-schemas') or '/usr/lib/x86_64-linux-gnu/glib-2.0/glib-compile-schemas'
    subprocess.run([compiler,'--strict',str(schemas)],check=True)
    with zipfile.ZipFile(out/f'marketticker-{flavor}.zip','w',zipfile.ZIP_DEFLATED) as z:
        for f in sorted(path.rglob('*')):
            if f.is_file(): z.write(f,f.relative_to(path))
