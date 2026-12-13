'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {inspectOciInventory,exposedRule}=require('../src/deploy/oci-inventory');
const region='ap-seoul-1',instanceId='ocid1.instance.oc1.ap-seoul-1.synthetic00001';
function client({authenticated=true,subscribed=true,running=true,staticIp=true,privateDb=true,rules=[],fail=false}={}){
 const calls=[];
 const b={sourceAuthenticated:authenticated};
 return {calls,
  async getRegionSubscription(x){calls.push(['subscription',x]);if(fail)throw Error('PRIVATE_OCI_FAILURE');return {...b,subscribed}},
  async getInstance(x){calls.push(['instance',x]);return {...b,id:instanceId,region,lifecycleState:running?'RUNNING':'STOPPED'}},
  async getInstanceNetwork(x){calls.push(['network',x]);return {...b,instanceId,region,
   staticEgressIpVerified:staticIp,databaseListenerPrivate:privateDb}},
  async listIngressRules(x){calls.push(['rules',x]);return {...b,items:rules}}
 };
}
const evaluate=(c)=>inspectOciInventory({client:c,region,instanceId,clock:()=>2000000000000});
test('synthetic authenticated OCI inventory reports only operator-review candidate',async()=>{
 const c=client();const r=await evaluate(c);
 assert.equal(r.observed,true);assert.equal(r.instanceRunning,true);
 assert.equal(r.readyForIsolatedTest,false);assert.equal(r.deploymentPerformed,false);
 assert.equal(r.customerDataMoved,false);assert.equal(c.calls.length,4);
 assert.equal(JSON.stringify(r).includes(instanceId),false);
});
test('no OCI client fails closed',async()=>await assert.rejects(inspectOciInventory({}),/READ_ONLY_OCI_CLIENT_REQUIRED/));
test('unsupported region rejected before any read',async()=>{const c=client();await assert.rejects(inspectOciInventory({client:c,region:'us-ashburn-1',instanceId}),/REGION_NOT_ALLOWED/);assert.equal(c.calls.length,0)});
test('untrusted snapshots are not verified OCI facts',async()=>{const r=await evaluate(client({authenticated:false}));assert.equal(r.observed,false);assert(r.reasons.includes('OCI_SOURCE_UNVERIFIED'))});
test('unsubscribed region blocks evidence',async()=>{const r=await evaluate(client({subscribed:false}));assert(r.reasons.includes('REGION_NOT_SUBSCRIBED'))});
test('stopped instance blocks evidence',async()=>{const r=await evaluate(client({running:false}));assert.equal(r.observed,false)});
test('non-static egress blocks SMS readiness evidence',async()=>{const r=await evaluate(client({staticIp:false}));assert(r.reasons.includes('STATIC_EGRESS_UNVERIFIED'))});
test('private database isolation must be observed',async()=>{const r=await evaluate(client({privateDb:false}));assert(r.reasons.includes('DATABASE_ISOLATION_UNVERIFIED'))});
test('public PostgreSQL 5432 ingress blocked',async()=>{
 const rule={direction:'INGRESS',source:'0.0.0.0/0',protocol:'TCP',destinationPortRange:{min:5432,max:5432}};
 assert.equal(exposedRule(rule),true);const r=await evaluate(client({rules:[rule]}));
 assert(r.reasons.includes('PUBLIC_DATABASE_PORT'));assert.equal(r.observed,false);
});
test('open IPv6 and unspecified TCP port range blocked',async()=>{
 assert.equal(exposedRule({direction:'INGRESS',source:'::/0',protocol:'6'}),true);
});
test('public HTTPS ingress is not mistakenly classified as DB exposure',async()=>{
 const rule={direction:'INGRESS',source:'0.0.0.0/0',protocol:'6',destinationPortRange:{min:443,max:443}};
 const r=await evaluate(client({rules:[rule]}));assert.equal(r.observed,true);
});
test('OCI read error redacts detailed exception and never treats failure as instance available',async()=>{
 const r=await evaluate(client({fail:true}));assert.equal(r.observed,false);
 assert.deepEqual(r.reasons,['OCI_READ_UNAVAILABLE']);assert.equal(r.deploymentPerformed,false);
});
