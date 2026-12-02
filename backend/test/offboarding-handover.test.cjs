require('reflect-metadata');
const test=require('node:test'),assert=require('node:assert/strict');
const {OffboardingService}=require('../dist/modules/offboarding/offboarding.service');
const {OffboardingCase,User,Department}=require('../dist/entities');
function fixture(status='IN_PROGRESS') {
 let row={id:7,userId:4,approvedById:2,status,lastWorkingDate:'2099-12-31',itHandoverConfirmedAt:null,financeSettledAt:null,workHandoverConfirmedAt:null,itNotifiedAt:new Date(),finalizedAt:null};
 const user={id:4,isActive:true,role:'EMPLOYEE'},approver={id:2,role:'HR'};
 let saves=0,notices=0,fail=false;
 const cases={findOne:async({where})=>where.id===row.id?{...row,user,approvedBy:approver}:null,
   save:async value=>{saves++;if(fail)throw Error('rollback test');row={...value};return row;}};
 const manager={getRepository:type=>type===OffboardingCase?cases:type===User?{findOne:async()=>user}:type===Department?{find:async()=>[]}:null,
   transaction:async action=>{const before={...row};try{return await action(manager);}catch(e){row=before;throw e;}}};
 cases.manager=manager;
 return {service:new OffboardingService(cases,{}, {triggerOffboardingApproved:async()=>{notices++;}}),get row(){return row;},user,
  get saves(){return saves;},get notices(){return notices;},fail:()=>{fail=true;}};
}
test('handover starts at zero despite delivered notices; persists selected server timestamps independently',async()=>{
 const f=fixture();const out=await f.service.confirmHandover(7,{itHandoverConfirmed:true});
 assert.ok(out.offboarding.handover.itHandoverConfirmedAt instanceof Date);
 assert.equal(out.offboarding.handover.completedCount,1);assert.equal(out.offboarding.handover.totalCount,3);
 assert.equal(out.offboarding.handover.financeSettledAt,null);assert.equal(out.offboarding.delivery.itNotified,true);
 assert.equal(f.row.status,'IN_PROGRESS');assert.equal(f.user.isActive,true);assert.equal(f.notices,0);
 const again=await f.service.confirmHandover(7,{financeSettled:true,workHandoverConfirmed:true});
 assert.equal(again.offboarding.handover.completedCount,3);assert.equal(f.row.status,'IN_PROGRESS');
});
test('repeat confirmation preserves first timestamps and avoids unnecessary writes',async()=>{
 const f=fixture();await f.service.confirmHandover(7,{itHandoverConfirmed:true});
 const initial=f.row.itHandoverConfirmedAt.getTime(),writes=f.saves;
 await f.service.confirmHandover(7,{itHandoverConfirmed:true});assert.equal(f.row.itHandoverConfirmedAt.getTime(),initial);assert.equal(f.saves,writes);
});
test('empty, false, malformed, forged timestamps and unknown fields are rejected before writes',async()=>{
 const f=fixture();for(const body of [null,[],{},true,{itHandoverConfirmed:false},{financeSettled:1},{workHandoverConfirmed:'true'},
  {itHandoverConfirmedAt:'2030-01-01'},{status:'COMPLETED'},{itHandoverConfirmed:true,unknown:true}]) {
  await assert.rejects(f.service.confirmHandover(7,body),e=>e.getStatus()===400);
 }assert.equal(f.saves,0);
 for(const id of [0,-1,1.5,'7'])await assert.rejects(f.service.confirmHandover(id,{financeSettled:true}),e=>e.getStatus()===400);
});
test('cancelled cases reject changes; closed cases can record actual handover without reopening accounts',async()=>{
 const cancelled=fixture('CANCELLED');await assert.rejects(cancelled.service.confirmHandover(7,{financeSettled:true}),e=>e.getStatus()===400);assert.equal(cancelled.saves,0);
 const closed=fixture('COMPLETED');closed.user.isActive=false;closed.row.finalizedAt=new Date();
 const result=await closed.service.confirmHandover(7,{financeSettled:true});assert.equal(result.offboarding.status,'COMPLETED');assert.equal(closed.user.isActive,false);
});
test('not found and write failure do not claim a successful handover',async()=>{
 const f=fixture();await assert.rejects(f.service.confirmHandover(999,{financeSettled:true}),e=>e.getStatus()===404);
 f.fail();await assert.rejects(f.service.confirmHandover(7,{itHandoverConfirmed:true,financeSettled:true}),/rollback test/);
 assert.equal(f.row.itHandoverConfirmedAt,null);assert.equal(f.row.financeSettledAt,null);assert.equal(f.notices,0);
});
