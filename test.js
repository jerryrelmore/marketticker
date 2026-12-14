const fs = require('node:fs'); const vm = require('node:vm'); const assert = require('node:assert/strict');
const ctx=vm.createContext({}); vm.runInContext(fs.readFileSync('core.js','utf8'),ctx);
const call=(s)=>vm.runInContext(s,ctx);
assert.equal(call(`JSON.stringify(parseSymbols('aapl, MSFT; AAPL invalid! ^gspc'))`),'["AAPL","MSFT","^GSPC"]');
assert.equal(call(`JSON.stringify(parseSymbols('!'))`),'["^GSPC","^DJI","^IXIC"]');
assert.equal(call(`parseSymbols(Array.from({length:20},(_,i)=>'A'+i).join(',')).length`),12);
const payload=(price,prev)=>JSON.stringify({chart:{result:[{meta:{regularMarketPrice:price,chartPreviousClose:prev,currency:'USD',regularMarketTime:1700000000},indicators:{quote:[{close:[99,null,100,price]}]}}],error:null}});
assert.equal(call(`percent(parseQuote('AAPL',${payload(102,100)}).percent)`),'+2.00%');
assert.equal(call(`percent(parseQuote('AAPL',${payload(98,100)}).percent)`),'−2.00%');
assert.equal(call(`percent(parseQuote('AAPL',${payload(100,100)}).percent)`),'0.00%');
assert.equal(call(`parseQuote('AAPL',${payload(102,100)}).points.length`),3);
assert.throws(()=>call(`parseQuote('AAPL',${payload(100,0)})`),/Missing/);
assert.throws(()=>call(`parseQuote('BAD',{chart:{result:null,error:{}}})`),/No market/);
console.log('9 quote/parser assertions passed');

{
    const ui = fs.readFileSync('ui.js','utf8');
    const ctx = vm.createContext({St:{Side:{BOTTOM:2}},Main:{},log:()=>{}});
    vm.runInContext(ui+'\nthis.MarketTicker=MarketTicker;',ctx);
    const find = ctx.findBottomDocks;
    const dock = (position, monitorIndex, container = {insert_child_at_index() {}}) =>
        ({name:'dashtodockContainer',_position:position,monitorIndex,dash:{_container:container}});
    const left = dock(3,0), second = dock(2,1), primary = dock(2,0), third = dock(2,2);
    const root = (...children) => ({get_children:()=>children});
    assert.equal(find(root(left)).length,0);
    assert.deepEqual(Array.from(find(root(second,root(primary),third)),v=>v.monitor),[1,0,2]);
    assert.equal(find(root(second,second)).length,1);
    assert.equal(find(root({name:'dashtodockContainer',_position:2})).length,0);
    const ticker = Object.create(ctx.MarketTicker.prototype);
    let location='dock', end='left', fail=null, attached=0, detached=0, visible=true;
    ticker.dockViews=new Map(); ticker.dockErrors=new Map(); ticker.dead=false;
    ticker.settings={get_string:k=>k==='widget-location'?location:end};
    ticker.button={menu:{close(){}},hide(){visible=false;},show(){visible=true;}};
    ticker.attachDock=(target,end)=>{
        if(target.dock===fail) throw Error('simulated failure');
        attached++;
        const view={target,end,button:{get_parent:()=>target.container,destroy(){}},
            menu:{isOpen:false,close(){},destroy(){}},manager:{removeMenu(){}}};
        ticker.dockViews.set(target.container,view);
    };
    const detach=ticker.detachDock.bind(ticker);
    ticker.detachDock=(...args)=>{detached++;detach(...args);};
    const setRoot=(...docks)=>{ctx.Main.uiGroup=root(...docks);};
    setRoot(primary,second); ticker.reconcileDock();
    assert.equal(ticker.dockViews.size,2); assert.equal(visible,false);
    const retained=ticker.dockViews.get(primary.dash._container);
    ticker.reconcileDock(); assert.equal(attached,2);
    setRoot(primary,third); ticker.reconcileDock();
    assert.equal(ticker.dockViews.size,2); assert.equal(detached,1);
    assert.equal(ticker.dockViews.get(primary.dash._container),retained);
    fail=second; setRoot(primary,second,third); ticker.reconcileDock();
    assert.equal(ticker.dockViews.size,2); assert.equal(ticker.dockErrors.size,1);
    fail=null; ticker.reconcileDock(); assert.equal(ticker.dockViews.size,3);
    ticker.dockViews.get(third.dash._container).menu.isOpen=true;
    assert.equal(ticker.anyDockMenuOpen(),true);
    end='right'; ticker.reconcileDock();
    assert.equal(ticker.dockViews.size,3); assert.ok([...ticker.dockViews.values()].every(v=>v.end==='right'));
    location='panel'; ticker.reconcileDock();
    assert.equal(ticker.dockViews.size,0); assert.equal(visible,true);
    location='dock'; setRoot(primary,second); ticker.reconcileDock();
    assert.equal(ticker.dockViews.size,2); assert.equal(visible,false);
    setRoot(); ticker.reconcileDock(); assert.equal(ticker.dockViews.size,0); assert.equal(visible,true);
    console.log('Multi-monitor dock discovery and lifecycle assertions passed');
}

{
    const ui = fs.readFileSync('ui.js','utf8');
    const ctx = vm.createContext({});
    vm.runInContext(ui,ctx);
    const draw=ctx.drawSparkline;
    const calls=[];
    const cr=new Proxy({}, {get:(_,method)=>(...args)=>calls.push([method,...args])});
    const quote={percent:1,points:[100,103,101,104]};
    assert.equal(draw(cr,100,30,quote,0.35,false),true);
    assert.deepEqual(calls.find(c=>c[0]==='setSourceRGBA'),['setSourceRGBA',0.18,0.74,0.43,0.35]);
    assert.equal(calls.filter(c=>c[0]==='stroke').length,1);
    assert.equal(calls.filter(c=>c[0]==='fill').length,0);
    calls.length=0;
    assert.equal(draw(cr,100,30,{percent:-1,points:[103,100]},0.35,false),true);
    assert.deepEqual(calls.find(c=>c[0]==='setSourceRGBA'),['setSourceRGBA',0.94,0.32,0.36,0.35]);
    calls.length=0;
    assert.equal(draw(cr,100,30,{percent:0,points:[100,100]},0.35,false),true);
    assert.ok(calls.filter(c=>c[0]==='lineTo').every(c=>Number.isFinite(c[2])&&c[2]===15));
    assert.equal(draw(cr,100,30,null),false);
    assert.equal(draw(cr,100,30,{points:[100]}),false);
    assert.equal(draw(cr,4,4,quote),false);
    calls.length=0; draw(cr,75,35,quote);
    assert.equal(calls.filter(c=>c[0]==='fill').length,1);
    const area={visible:false,repaints:0,show(){this.visible=true;},hide(){this.visible=false;},queue_repaint(){this.repaints++;}};
    const state={area,quote:null,opacity:0};
    const update=ctx.updateTickerOverlay;
    update(state,quote,true,0.35); assert.equal(area.visible,true); assert.equal(area.repaints,1);
    update(state,quote,true,0.35); assert.equal(area.repaints,1);
    update(state,quote,true,0.6); assert.equal(area.repaints,2);
    update(state,quote,false,0.6); assert.equal(area.visible,false);
    update(state,quote,true,0.6); assert.equal(area.repaints,3);
    update(state,null,true,0.6); assert.equal(area.visible,false);
    console.log('Background sparkline color, geometry, opacity, toggle and repaint assertions passed');
}
