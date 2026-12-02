const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const ts=require('typescript'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const file=path.resolve(__dirname,'../src/components/OffboardingHandoverChecklist.tsx');
function load(mock=React){const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));const original=m.require.bind(m);m.require=name=>name==='react'?mock:original(name);
 m._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText,file);return m.exports.OffboardingHandoverChecklist;}
const base={id:7,status:'IN_PROGRESS',delivery:{itNotified:true,financeNotified:true,employeeNotified:true,telegramNotified:true}};
function render(record=base,props={}){return renderToStaticMarkup(React.createElement(load(),{record,busy:false,onSave:async()=>{},...props}));}
test('delivery success does not complete handover; old cases show zero with all three clear labels',()=>{
 const html=render();for(const text of ['0/3 hoàn tất','IT đã thu hồi tài sản','Kế toán đã hoàn tất quyết toán','Đã bàn giao công việc','Lưu xác nhận'])assert.ok(html.includes(text),text);
 assert.match(html,/<progress[^>]+value="0"/);assert.equal((html.match(/type="checkbox"/g)||[]).length,3);assert.doesNotMatch(html,/checked=""/);
});
test('persisted confirmations show date/time and completion, even on closed cases; cancelled/read-only is disabled',()=>{
 const time='2026-12-01T01:15:00Z',handover={itHandoverConfirmedAt:time,financeSettledAt:time,workHandoverConfirmedAt:time};
 const html=render({...base,status:'COMPLETED',handover});assert.match(html,/3\/3 hoàn tất/);assert.match(html,/08:15/);assert.doesNotMatch(html,/<button[^>]*>Lưu xác nhận<\/button>/);
 assert.match(render({...base,status:'CANCELLED'}),/<fieldset disabled=""/);assert.doesNotMatch(render({...base,status:'CANCELLED'}),/Lưu xác nhận/);
 assert.match(render(base,{onSave:undefined}),/<fieldset disabled=""/);assert.match(render(base,{busy:true}),/<fieldset disabled=""/);
});
function walk(node,predicate,out=[]){if(!node||typeof node!=='object')return out;if(predicate(node))out.push(node);React.Children.forEach(node.props?.children,c=>walk(c,predicate,out));return out;}
function harness({failure=false}={}){
 let states=[{itHandoverConfirmed:true},'',false],index=0,ref={current:false},calls=[],finish;
 const Component=load({...React,useRef:()=>ref,useState:()=>{const key=index++;return[states[key],v=>{states[key]=typeof v==='function'?v(states[key]):v;}];}});
 const tree=()=>{index=0;return Component({record:base,busy:false,onSave:input=>{calls.push(input);return new Promise((resolve,reject)=>{finish=()=>failure?reject(Error('Mạng tạm lỗi')):resolve();});}});};
 return {states,calls,tree,finish:()=>finish()};
}
test('explicit Save sends only checked items and prevents duplicate clicks until completion',async()=>{
 const h=harness(),button=walk(h.tree(),n=>n.type==='button'&&n.props.children==='Lưu xác nhận')[0];
 button.props.onClick();button.props.onClick();assert.equal(h.calls.length,1);assert.deepEqual(h.calls[0],{itHandoverConfirmed:true});
 h.finish();await new Promise(r=>setImmediate(r));assert.deepEqual(h.states[0],{});assert.equal(h.states[2],false);
});
test('a failed save retains pending selections and displays a recoverable error',async()=>{
 const h=harness({failure:true});walk(h.tree(),n=>n.type==='button'&&n.props.children==='Lưu xác nhận')[0].props.onClick();h.finish();await new Promise(r=>setImmediate(r));
 assert.deepEqual(h.states[0],{itHandoverConfirmed:true});assert.equal(h.states[1],'Mạng tạm lỗi');assert.equal(h.states[2],false);
});
