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
    const vm = require('node:vm');
    const fs = require('node:fs');
    const ui = fs.readFileSync('ui.js','utf8');
    const helper = ui.slice(ui.indexOf('function findBottomDock('),ui.indexOf('class MarketTicker {'));
    const find = vm.runInNewContext(helper+'; findBottomDock', {St:{Side:{BOTTOM:2}}});
    const assert = require('node:assert/strict');
    const container = {insert_child_at_index() {}};
    const dock = (position, monitorIndex) => ({name:'dashtodockContainer',_position:position,monitorIndex,dash:{_container:container}});
    const left = dock(3,0), bottom = dock(2,1), primary = dock(2,0);
    const root = (...children) => ({get_children:()=>children});
    assert.equal(find(root(left),0),null);
    assert.equal(find(root(bottom,root(primary)),0).dock,primary);
    assert.equal(find(root(bottom),0).dock,bottom);
    assert.equal(find(root({name:'dashtodockContainer',_position:2}),0),null);
    console.log('Dock discovery: 4 tests passed');
}
