'use strict';
// P22 OCI inventory: injected authenticated read-only adapter only.
// No OCI credentials, compute creation, network changes, data movement or deployment.
const REGIONS=new Set(['ap-seoul-1','ap-osaka-1']);
const LIFECYCLE=new Set(['RUNNING','STOPPED','PROVISIONING','TERMINATING','TERMINATED']);
const VM_ID=/^ocid1\.instance\.[a-z0-9._-]{10,256}$/;
const CIDR_OPEN=new Set(['0.0.0.0/0','::/0']);
const DB_PORTS=new Set([5432,3306,1521]);
class InventoryError extends Error{constructor(code){super(code);this.code=code}}
function safePort(value){return Number.isInteger(value)&&value>=0&&value<=65535}
function includesDbPort(rule) {
 if(!rule||!['TCP','6',6].includes(rule.protocol))return false;
 const min=rule.destinationPortRange?.min;
 const max=rule.destinationPortRange?.max;
 // Missing TCP destination range means ALL ports, even when the source is "safe".
 return min===undefined||max===undefined||
  (safePort(min)&&safePort(max)&&[...DB_PORTS].some(p=>min<=p&&p<=max));
}
function exposedRule(rule){
 return rule&&rule.direction==='INGRESS'&&CIDR_OPEN.has(rule.source)&&includesDbPort(rule);
}
async function inspectOciInventory({client,region,instanceId,clock=()=>Date.now()}){
 if(!client||typeof client.getRegionSubscription!=='function'||
  typeof client.getInstance!=='function'||typeof client.getInstanceNetwork!=='function'||
  typeof client.listIngressRules!=='function'||typeof clock!=='function')
  throw new InventoryError('READ_ONLY_OCI_CLIENT_REQUIRED');
 if(!REGIONS.has(region))throw new InventoryError('REGION_NOT_ALLOWED');
 if(typeof instanceId!=='string'||!VM_ID.test(instanceId))throw new InventoryError('INVALID_INSTANCE_ID');
 const reasons=[];
 // Authenticated adapter must return independently observed responses from OCI.
 // Do NOT allow browser-provided snapshots to count as operational evidence.
 let subscription,instance,network,rules;
 try {
  subscription=await client.getRegionSubscription({region});
  instance=await client.getInstance({region,instanceId});
  network=await client.getInstanceNetwork({region,instanceId});
  rules=await client.listIngressRules({region,instanceId});
 }catch{
  return Object.freeze({observed:false,readyForIsolatedTest:false,region,
   reasons:Object.freeze(['OCI_READ_UNAVAILABLE']),deploymentPerformed:false,
   customerDataMoved:false});
 }
 const authenticated=[subscription,instance,network,rules].every(x=>x?.sourceAuthenticated===true);
 if(!authenticated)reasons.push('OCI_SOURCE_UNVERIFIED');
 if(subscription?.subscribed!==true)reasons.push('REGION_NOT_SUBSCRIBED');
 if(instance?.id!==instanceId||instance?.region!==region||
   !LIFECYCLE.has(instance?.lifecycleState)||instance?.lifecycleState!=='RUNNING')
  reasons.push('INSTANCE_NOT_RUNNING_OR_MISMATCHED');
 if(network?.instanceId!==instanceId||network?.region!==region)reasons.push('NETWORK_IDENTITY_MISMATCH');
 if(network?.staticEgressIpVerified!==true)reasons.push('STATIC_EGRESS_UNVERIFIED');
 if(network?.databaseListenerPrivate!==true)reasons.push('DATABASE_ISOLATION_UNVERIFIED');
 if(!Array.isArray(rules?.items))reasons.push('NETWORK_RULES_UNVERIFIED');
 else if(rules.items.some(exposedRule))reasons.push('PUBLIC_DATABASE_PORT');
 const observed=authenticated && reasons.length===0;
 // Operational proof (billing, MFA, TLS, backups, privacy) remains a separate gate.
 return Object.freeze({
  observed,region,readyForIsolatedTest:false,operatorReviewRequired:true,
  instanceRunning:instance?.lifecycleState==='RUNNING',
  staticEgressVerified:network?.staticEgressIpVerified===true,
  reasons:Object.freeze(reasons),
  observedAtMs:clock(),deploymentPerformed:false,customerDataMoved:false,
  customerMessagesSent:false
 });
}
module.exports={inspectOciInventory,InventoryError,exposedRule,includesDbPort};
