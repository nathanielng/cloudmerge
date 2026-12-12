/* CloudMerge engine — pure, deterministic, no DOM.
   The browser UI and the Lambda verifier both run this exact file.
   A run is fully described by (seed, mode, action log); replaying the log reproduces the score. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CloudMergeEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
'use strict';

const COLS = 7, MAX_ACCOUNTS = 5, STACK_COST = 80, SCP_COST = 200, TICK_MS = 25000, ENERGY_PRICE = 60, ENERGY_PACK = 25, SKIP_COST = 40;
const DECOM_COINS = 220;
/* Energy packs get dearer each time, so a run cannot be propped up indefinitely by selling junk. */
const packPrice = s => ENERGY_PRICE * (s.buys + 1);

/* orderSlots: how many requests are open at once. autoMs: free spawn from every stack on that cadence.
   preDeploy: stacks placed free at kickoff. tiers: stack levels must be unlocked and pay escalating bonuses. */
const MODES = {
  energy:    { name:'Energy trial', budget:150, cap:250, limit:null,   orderSlots:3, autoMs:0,    preDeploy:null, tiers:false, maxTicks:60,
               desc:'No clock. 150 energy to start, deliveries are the only refill.' },
  time:      { name:'Time trial',   budget:300, cap:400, limit:300000, orderSlots:3, autoMs:0,    preDeploy:null, tiers:false,
               desc:'Five minutes on the clock, 300 energy, highest score wins.' },
  lightning: { name:'Lightning',    budget:400, cap:600, limit:420000, orderSlots:6, autoMs:8000,
               preDeploy:['net','app','sec','data','edge','ops','ai'], tiers:false,
               desc:'Seven minutes. Every stack is deployed at kickoff and auto-deploys every 8 seconds. Six open requests.' },
  capstone:  { name:'Capstone',     budget:200, cap:400, limit:null,   orderSlots:4, autoMs:0,    preDeploy:null, tiers:true, maxTicks:90, campaign:true,
               desc:'The full estate, no clock. Stacks come in four levels; unlock them in order and higher-level services pay more.' },

  /* ---------- Campaign chapters ----------
     A chapter is a mode with a fixed seed, so everyone plays the same opening and a chapter leaderboard is fair.
     verbs: the only actions allowed (anything else is rejected, so logs stay verifiable).
     script: the first spawns from each stack, so the opening always teaches what it should.
     orders: the first requests, in order; pool: blueprints drawn after that.
     goal: every condition must hold to finish; the run ends the moment it does.
     stars: the 2nd and 3rd stars (the 1st is the goal). */
  'ch1-1':{ name:'Hello, Subnet', num:'1.1', chapter:true, seed:'campaign-1.1', budget:12, cap:60, limit:null, orderSlots:1, autoMs:0, tiers:false,
    preDeploy:['net'], stacks:['net'], verbs:['spawn','move','deliver'],
    orders:['Lab network','Two-AZ network'], pool:['Lab network','Two-AZ network'],
    goal:{deliveries:2}, stars:{maxSpent:8, maxMs:90000},
    desc:'Spawn, merge and ship your first network.',
    intro:'A customer needs a small lab network. Deploy services from your Network stack, merge them up, and ship what they ask for.',
    note:['Spawn and merge','Tap a stack to deploy a tier-1 service for 1 energy. Drag one service onto an identical one to merge them into the next tier: two Subnets make a VPC. A request lists the services a customer needs; when all of them are on your board, Deliver lights up.'] },
  'ch1-2':{ name:'Lift and shift', num:'1.2', chapter:true, seed:'campaign-1.2', budget:16, cap:60, limit:null, orderSlots:2, autoMs:0, tiers:false,
    preDeploy:['net','app'], stacks:['net','app'], verbs:['spawn','move','deliver'],
    script:{app:[['compute',0],['compute',0],['storage',0],['storage',0],['compute',0],['storage',0],['compute',0],['storage',0]]},
    orders:['Web server','Lift and shift'], pool:['Web server','Lift and shift','Subnet layout'],
    goal:{deliveries:3}, stars:{maxSpent:16, maxMs:150000},
    desc:'One stack, two chains: compute and storage.',
    intro:'A ministry is moving two on-premises servers to AWS. Your new App stack deploys both compute and storage, so watch what comes out.',
    note:['Stacks and chains','Each stack is CloudFormation scoped to one layer. Some deploy more than one chain: the App stack gives you EC2 (compute) and EBS (storage). Tap any service to see its name and what two of them merge into. Order chips turn green when that service is on your board.'] },
  'ch1-3':{ name:'Running lean', num:'1.3', chapter:true, seed:'campaign-1.3', budget:20, cap:80, limit:null, orderSlots:3, autoMs:0, tiers:false,
    preDeploy:['net','app'], stacks:['net','app'], verbs:['spawn','move','deliver','skip','sell','buy'],
    orders:['Subnet layout','File server','Web server'], pool:['Lift and shift','Subnet layout','Web server','File server','Scale-out fleet','Public subnet tier'],
    goal:{deliveries:5}, stars:{minScore:800, maxSpent:40},
    desc:'Energy never refills on its own. Make it last.',
    intro:'Five customers, three open requests, and only 20 energy. Deliveries are the only refill, so pick the requests that pay back.',
    note:['The energy economy','Energy never regenerates. Each delivery refunds the energy shown on the request (⚡), so cheap requests keep you going and big ones score more. Skip a request you don\'t want for 40 coins. Sell a spare service for coins. Coins buy energy packs, but each pack costs more than the last.'] },
  'ch1-4':{ name:'Infrastructure as code', num:'1.4', chapter:true, seed:'campaign-1.4', budget:30, cap:100, limit:null, orderSlots:2, autoMs:0, tiers:false,
    preDeploy:['net','app'], stacks:['net','app'], verbs:['spawn','move','deliver','skip','sell','buy','upgrade','decommission'],
    orders:['Lift and shift','Subnet layout'], pool:['Lift and shift','Subnet layout','Web server','File server','Scale-out fleet','Private subnet tier'],
    goal:{cl:2, reach:[['network',4]], decoms:1}, stars:{maxSpent:42, minScore:700},
    desc:'Upgrade to CDK L2 and reach the top of a chain.',
    intro:'Your stacks are plain CloudFormation, so they only deploy tier-1 services. Earn coins, move to CDK L2 constructs, and build a Transit Gateway.',
    note:['CDK levels and tier 5','Upgrading a stack from L1 constructs to CDK L2 (and later L3 patterns) makes it deploy higher tiers some of the time. Tier 5 is the top of a chain: your first one in each chain pays a 100-point bonus, but it cannot merge further. Deliver it or decommission it for coins so it does not clog the board.'] }
};
const CHAPTER_IDS = Object.keys(MODES).filter(k=>MODES[k].chapter);
const CAMPAIGN = [
  {act:1, name:'Foundation', blurb:'Learn the ropes: spawn, merge, deliver, and make your energy last.', chapters:['ch1-1','ch1-2','ch1-3','ch1-4']},
  {act:2, name:'Governance', blurb:'Security and data stacks, the Account Factory, OUs, SCPs and RAM sharing.', planned:['Security baseline','Account Factory','Guardrails and SCPs','Sharing with RAM']},
  {act:3, name:'Scale',      blurb:'The edge, observability, and your first AI teammates.', planned:['Front door','Hiring Kiro','Owning operations']},
  {act:4, name:'Intelligence', blurb:'Bedrock, AgentCore and the Security Agent, then the full estate.', planned:['First model','RAG chatbot'], capstone:'capstone'}
];
const ALL_VERBS = ['spawn','move','deliver','skip','decommission','sell','buy','upgrade','share','vend','stack','scp','hire','unlock','auto','tick'];
const allowed = (s,v) => { const vs = MODES[s.mode].verbs; return !vs || vs.includes(v); };

/* Stack levels for the Capstone. Unlock a level only once every earlier level is unlocked;
   a delivery pays the bonus of the highest-level service in it. */
const STACK_TIER = { net:1, app:1, sec:2, data:2, edge:3, ops:3, ai:4 };
const TIERS = {
  1:{ name:'Foundation',  cost:0,    bonus:1,    stacks:['net','app'],  blurb:'Networking and workloads.' },
  2:{ name:'Platform',    cost:250,  bonus:1.35, stacks:['sec','data'], blurb:'Security and data. Deliveries pay 1.35×.' },
  3:{ name:'Experience',  cost:600,  bonus:1.7,  stacks:['edge','ops'], blurb:'Edge, identity and observability. Deliveries pay 1.7×.' },
  4:{ name:'Intelligence',cost:1200, bonus:2.2,  stacks:['ai'],         blurb:'Generative AI. Deliveries pay 2.2×.' }
};
const chainTier = chain => { for(const [k,st] of Object.entries(STACKS)) if(st.chains.includes(chain)) return STACK_TIER[k]; return 1; };
const bpTier = reqs => Math.max(...reqs.map(r=>chainTier(r.chain||r[0])));

const CHAINS = {
  compute:{name:'Compute',c:'var(--compute)',items:[
    ['EC2','EC2 instance','<rect x="9" y="9" width="22" height="22" rx="3"/><rect x="15" y="15" width="10" height="10"/><path d="M14 5v4M20 5v4M26 5v4M14 31v4M20 31v4M26 31v4"/>'],
    ['ASG','Auto Scaling group','<rect x="5" y="16" width="9" height="11" rx="2"/><rect x="15.5" y="16" width="9" height="11" rx="2"/><rect x="26" y="16" width="9" height="11" rx="2"/><path d="M20 12V5M16 9l4-4 4 4"/>'],
    ['ECS','Elastic Container Service','<rect x="7" y="21" width="12" height="9" rx="1"/><rect x="21" y="21" width="12" height="9" rx="1"/><rect x="14" y="10" width="12" height="9" rx="1"/><path d="M10 25h6M24 25h6M17 14h6"/>'],
    ['EKS','Elastic Kubernetes Service','<path d="M20 5l13 7.5v15L20 35 7 27.5v-15z"/><circle cx="20" cy="20" r="5"/><path d="M20 15v-5M20 25v5M15.7 17.5l-4.5-2.6M24.3 17.5l4.5-2.6M15.7 22.5l-4.5 2.6M24.3 22.5l4.5 2.6"/>'],
    ['Lambda','Lambda function','<path d="M11 8h6l10 24h5M8 32l8.5-17"/>']]},
  storage:{name:'Storage',c:'var(--storage)',items:[
    ['EBS','EBS volume','<ellipse cx="20" cy="12" rx="9" ry="4"/><path d="M11 12v16c0 2.2 4 4 9 4s9-1.8 9-4V12"/>'],
    ['S3','S3 bucket','<ellipse cx="20" cy="10" rx="11" ry="3.5"/><path d="M9 10l3 22h16l3-22"/><path d="M13 22c2 1.5 12 1.5 14 0"/>'],
    ['EFS','Elastic File System','<path d="M6 12h10l3 3h15v17H6z"/><path d="M12 22h16M12 27h10"/>'],
    ['FSx','Amazon FSx','<path d="M6 12h10l3 3h15v17H6z"/><path d="M22 18l-5 7h6l-3 6"/>'],
    ['Glacier','S3 Glacier','<path d="M20 6v28M8 13l24 14M8 27l24-14M20 6l-4 4M20 6l4 4M20 34l-4-4M20 34l4-4"/>']]},
  network:{name:'Networking',c:'var(--network)',items:[
    ['Subnet','Subnet','<rect x="8" y="8" width="24" height="24" rx="3" stroke-dasharray="4 3"/><circle cx="20" cy="20" r="3"/>'],
    ['VPC','Virtual Private Cloud','<path d="M12 31a6.5 6.5 0 0 1-1-12.9A8.5 8.5 0 0 1 27.5 15 6.5 6.5 0 0 1 29 31z"/>'],
    ['IGW','Internet Gateway','<circle cx="20" cy="20" r="13"/><path d="M7 20h26M20 7c-5 5-5 21 0 26M20 7c5 5 5 21 0 26"/>'],
    ['NAT','NAT Gateway','<path d="M7 14h22l-5-5M33 26H11l5 5"/>'],
    ['TGW','Transit Gateway','<circle cx="20" cy="20" r="5"/><circle cx="20" cy="7" r="3"/><circle cx="20" cy="33" r="3"/><circle cx="7" cy="20" r="3"/><circle cx="33" cy="20" r="3"/><path d="M20 10v5M20 25v5M10 20h5M25 20h5"/>']]},
  security:{name:'Security',c:'var(--security)',items:[
    ['SG','Security Group','<path d="M20 6l12 4v10c0 7-5 12-12 15-7-3-12-8-12-15V10z"/>'],
    ['NACL','Network ACL','<path d="M20 6l12 4v10c0 7-5 12-12 15-7-3-12-8-12-15V10z"/><path d="M15 16h10M15 21h10M15 26h6"/>'],
    ['KMS','KMS key','<rect x="10" y="18" width="20" height="15" rx="3"/><path d="M14 18v-5a6 6 0 0 1 12 0v5"/><circle cx="20" cy="25" r="2"/>'],
    ['Firewall','Network Firewall','<rect x="6" y="15" width="28" height="18"/><path d="M6 21h28M6 27h28M16 15v6M26 21v6M16 27v6"/><path d="M20 4l5 4-5 4-5-4z"/>'],
    ['GuardDuty','GuardDuty','<path d="M4 20c5-8 11-12 16-12s11 4 16 12c-5 8-11 12-16 12S9 28 4 20z"/><circle cx="20" cy="20" r="4"/>']]},
  database:{name:'Database',c:'var(--database)',items:[
    ['RDS','RDS instance','<ellipse cx="20" cy="11" rx="11" ry="4.5"/><path d="M9 11v18c0 2.5 5 4.5 11 4.5s11-2 11-4.5V11"/><path d="M9 20c0 2.5 5 4.5 11 4.5s11-2 11-4.5"/>'],
    ['DDB','DynamoDB table','<ellipse cx="20" cy="11" rx="11" ry="4.5"/><path d="M9 11v18c0 2.5 5 4.5 11 4.5s11-2 11-4.5V11"/><path d="M22 16l-5 7h6l-4 7"/>'],
    ['Aurora','Aurora cluster','<ellipse cx="20" cy="13" rx="11" ry="4.5"/><path d="M9 13v16c0 2.5 5 4.5 11 4.5s11-2 11-4.5V13"/><path d="M20 2v4M8 5l2 3M32 5l-2 3"/>'],
    ['Cache','ElastiCache','<rect x="8" y="8" width="24" height="24" rx="4"/><path d="M22 12l-8 10h7l-3 8 8-10h-7z"/>'],
    ['Redshift','Redshift warehouse','<path d="M7 33h26M11 29V19M18 29V10M25 29V15M32 29V23"/>']]},
  ai:{name:'Generative AI',c:'var(--ai)',items:[
    ['Model','Bedrock foundation model','<circle cx="20" cy="20" r="4"/><circle cx="8" cy="11" r="3"/><circle cx="32" cy="11" r="3"/><circle cx="8" cy="29" r="3"/><circle cx="32" cy="29" r="3"/><path d="M10.5 12.8l6.3 4.7M29.5 12.8l-6.3 4.7M10.5 27.2l6.3-4.7M29.5 27.2l-6.3-4.7"/>'],
    ['KB','Bedrock Knowledge Base','<path d="M7 8h9a4 4 0 0 1 4 4v20a4 4 0 0 0-4-4H7zM33 8h-9a4 4 0 0 0-4 4v20a4 4 0 0 1 4-4h9z"/><path d="M11 14h4M11 19h4M25 14h4M25 19h4"/>'],
    ['Agent','Bedrock Agent','<rect x="8" y="13" width="24" height="18" rx="5"/><circle cx="15" cy="21" r="2"/><circle cx="25" cy="21" r="2"/><path d="M20 13V7M16 7h8M15 26h10"/>'],
    ['Runtime','AgentCore Runtime','<circle cx="20" cy="20" r="12"/><path d="M17 14.5l8.5 5.5-8.5 5.5z"/>'],
    ['Gateway','AgentCore Gateway','<rect x="13" y="6" width="14" height="28" rx="2"/><path d="M3 20h8M8 16l3 4-3 4M29 20h8M34 16l3 4-3 4"/>']]},
  analytics:{name:'Analytics',c:'var(--analytics)',items:[
    ['Kinesis','Kinesis data stream','<path d="M5 13c5-5 10-5 15 0s10 5 15 0M5 21c5-5 10-5 15 0s10 5 15 0M5 29c5-5 10-5 15 0s10 5 15 0"/>'],
    ['Glue','Glue ETL job','<circle cx="11" cy="20" r="5"/><circle cx="29" cy="20" r="5"/><path d="M16 20h8M20 14v12"/>'],
    ['Athena','Athena query','<circle cx="17" cy="17" r="9"/><path d="M23.5 23.5L33 33M12.5 14.5h9M12.5 19.5h9"/>'],
    ['Studio','SageMaker Unified Studio','<rect x="6" y="7" width="28" height="19" rx="2"/><path d="M14 31h12M20 26v5"/><path d="M11 20l5-6 4 3 4-5 5 3"/>'],
    ['Quick Sight','Quick Sight dashboard','<rect x="6" y="7" width="12" height="12" rx="2"/><rect x="22" y="7" width="12" height="12" rx="2"/><rect x="6" y="23" width="28" height="10" rx="2"/><path d="M9 16l3-4 2 2 3-4M25 16v-5M28 16v-3M31 16v-6M10 28h20"/>']]},
  edge:{name:'Edge',c:'var(--edge)',items:[
    ['Route 53','Route 53 hosted zone','<path d="M20 34V6"/><path d="M11 10h14l4 4-4 4H11z"/><path d="M29 22H15l-4 4 4 4h14z"/>'],
    ['CloudFront','CloudFront distribution','<path d="M12 27a6 6 0 0 1-1-11.9A8 8 0 0 1 26.5 12 6 6 0 0 1 29 27z"/><circle cx="20" cy="20" r="2.5"/><path d="M20 23v9M12 32h16"/>'],
    ['CF Funcs','CloudFront Functions','<path d="M12 31a6.5 6.5 0 0 1-1-12.9A8.5 8.5 0 0 1 27.5 15 6.5 6.5 0 0 1 29 31z"/><path d="M22 17l-5 7h6l-4 7"/>'],
    ['Lambda@Edge','Lambda@Edge','<circle cx="20" cy="20" r="13"/><path d="M14 12h4l7 16h3M12 28l6-11"/>'],
    ['Global Accel','Global Accelerator','<circle cx="24" cy="20" r="10"/><path d="M14 20h20M24 10c-4 4-4 16 0 20M24 10c4 4 4 16 0 20M4 15h6M2 20h8M4 25h6"/>']]},
  identity:{name:'Identity',c:'var(--identity)',items:[
    ['IAM user','IAM user','<circle cx="20" cy="14" r="6"/><path d="M8 34c0-7 5-11 12-11s12 4 12 11"/>'],
    ['IAM role','IAM role','<circle cx="16" cy="14" r="6"/><path d="M5 34c0-7 5-11 11-11 3 0 5 .8 7 2"/><circle cx="29" cy="27" r="4"/><path d="M32 30l4 4M34 32l2-2"/>'],
    ['User pool','Cognito user pool','<circle cx="14" cy="14" r="5"/><circle cx="26" cy="14" r="5"/><path d="M4 32c0-6 4-10 10-10s10 4 10 10M22 22c6 0 10 4 10 10"/>'],
    ['Identity pool','Cognito identity pool','<rect x="5" y="10" width="30" height="20" rx="3"/><circle cx="14" cy="20" r="4"/><path d="M22 17h8M22 23h8"/>'],
    ['Verified Perm','Verified Permissions','<path d="M20 6l12 4v10c0 7-5 12-12 15-7-3-12-8-12-15V10z"/><path d="M14 20l4 4 8-8"/>']]},
  observability:{name:'Observability',c:'var(--observability)',items:[
    ['CW metrics','CloudWatch metrics','<path d="M6 32h28M8 26l7-8 6 5 6-9 5 4"/>'],
    ['CW logs','CloudWatch Logs','<rect x="9" y="6" width="22" height="28" rx="2"/><path d="M14 13h12M14 19h12M14 25h8"/>'],
    ['CloudTrail','CloudTrail','<path d="M6 34c6-8 10-12 14-14s8-2 14-8"/><circle cx="34" cy="8" r="2.5"/><path d="M10 26l3 3M18 20l3 3M26 15l3 3"/>'],
    ['X-Ray','X-Ray traces','<circle cx="8" cy="20" r="3"/><circle cx="20" cy="12" r="3"/><circle cx="20" cy="28" r="3"/><circle cx="32" cy="20" r="3"/><path d="M11 19l6-5M11 21l6 5M23 13l6 5M23 27l6-5"/>'],
    ['CW dashboard','CloudWatch dashboard','<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="22" y="6" width="12" height="12" rx="2"/><rect x="6" y="22" width="12" height="12" rx="2"/><rect x="22" y="22" width="12" height="12" rx="2"/>']]}
};

const STACK_GLYPH = '<path d="M20 6l13 7-13 7-13-7z"/><path d="M7 20l13 7 13-7M7 27l13 7 13-7"/>';
const STACKS = {
  net:{code:'NET',name:'Network stack',chains:['network'],desc:'VPCs, subnets and gateways.'},
  sec:{code:'SEC',name:'Security stack',chains:['security'],desc:'Security groups, NACLs, keys, firewall, GuardDuty.'},
  app:{code:'APP',name:'App stack',chains:['compute','storage'],desc:'Compute and storage for workloads.'},
  data:{code:'DATA',name:'Data stack',chains:['database','analytics'],desc:'Databases and analytics.'},
  ai:{code:'AI',name:'AI stack',chains:['ai'],desc:'Bedrock and AgentCore.'},
  edge:{code:'EDGE',name:'Edge stack',chains:['edge','identity'],desc:'Front door: DNS, CDN and identity.'},
  ops:{code:'OPS',name:'Observability stack',chains:['observability'],desc:'CloudWatch, CloudTrail and X-Ray.'}
};
const CL = {1:{name:'CloudFormation (CDK L1)',p:[1,0,0]},2:{name:'CDK L2 constructs',p:[.7,.3,0]},3:{name:'CDK L3 patterns',p:[.55,.3,.15]}};
const CL_COST = {2:120,3:350};

const AGENT_GLYPH = '<rect x="8" y="13" width="24" height="18" rx="5"/><circle cx="15" cy="21" r="2"/><circle cx="25" cy="21" r="2"/><path d="M20 13V7M16 7h8M15 26h10"/>';
const AGENTS = {
  kiro:{name:'Kiro',cost:120,stacks:['net','app','ai','edge'],deploy:true,merge:false,
    lock:'Reach architect level 2',effect:'Spec-driven deployments: deploys from Network, App, AI and Edge stacks and raises the tier of your own spawns there.'},
  quick:{name:'Amazon Quick',cost:150,stacks:['data'],deploy:true,merge:true,
    lock:'Reach architect level 3',effect:'Self-serve analytics: deploys from the Data stack and auto-merges database and analytics services.'},
  kiroauto:{name:'Kiro autonomous agent',cost:400,stacks:['net','app','ai','edge'],deploy:false,merge:true,
    lock:'Hire Kiro and reach level 5',effect:'Works while you plan: auto-merges compute, storage, network, AI, edge and identity services.'},
  secagent:{name:'AWS Security Agent',cost:250,stacks:['sec'],deploy:true,merge:true,
    lock:'Reach GuardDuty (Security tier 5) anywhere in your org',effect:'Owns the Security stack: deploys and auto-merges security services. Kiro cannot touch this stack.'},
  devops:{name:'AWS DevOps Agent',cost:250,stacks:['ops'],deploy:true,merge:true,
    lock:'Reach a CloudWatch dashboard (Observability tier 5) anywhere in your org',effect:'Owns the Observability stack: deploys and auto-merges CloudWatch, CloudTrail and X-Ray.'}
};
const unlockFns = {
  kiro: s => s.level >= 2,
  quick: s => s.level >= 3,
  kiroauto: s => s.hired.kiro && s.level >= 5,
  secagent: s => !!s.reached.security,
  devops: s => !!s.reached.observability
};

const OUS = {
  sandbox:{name:'Sandbox OU',c:'var(--ou-sandbox)',mult:1,rows:8,prefix:'sandbox',rule:'No guardrails. Standard rewards.'},
  workloads:{name:'Workloads OU',c:'var(--ou-workloads)',mult:1.5,rows:9,prefix:'prod',rule:'Encryption at rest: deliveries need a KMS key on this board. 1.5× rewards.',
    scp:{name:'Require audit trail',mult:1.8,rule:'SCP attached: deliveries also need CloudTrail on this board. 1.8× rewards.'}},
  infra:{name:'Infrastructure OU',c:'var(--ou-infra)',mult:1.3,rows:8,prefix:'network',rule:'Compute denied: no App stacks or compute services here. 1.3× rewards.',
    scp:{name:'Deny internet gateways',mult:1.6,rule:'SCP attached: no Internet Gateways here, compute still denied. 1.6× rewards.'}}
};
const CUSTOMERS = ['Health ministry','City council','National university','Tax office','Transport authority','Public library','Election commission','Polytechnic','Port operator','Central bank','Statistics bureau','Public hospital'];

const BLUEPRINTS = [
  ['Lift and shift',1,[['compute',1],['storage',1],['network',1]]],
  ['Subnet layout',1,[['network',0],['network',1],['storage',0]]],
  ['Public subnet tier',3,[['network',0],['network',2],['compute',1]]],
  ['File server',1,[['storage',2],['network',1],['compute',0]]],
  ['Scale-out fleet',2,[['compute',2],['network',1],['storage',1]]],
  ['Private subnet tier',2,[['network',3],['compute',1],['storage',0]]],
  ['Static website',1,[['storage',1],['edge',0],['edge',1]]],
  ['Batch compute',1,[['compute',1],['storage',0],['security',0]]],
  ['Secure landing zone',2,[['network',1],['security',1],['identity',1]]],
  ['3-tier web app (EC2)',2,[['compute',1],['database',0],['network',1]]],
  ['Streaming ingest',2,[['analytics',0],['analytics',1],['storage',1]]],
  ['Observability baseline',2,[['observability',0],['observability',1],['observability',2]]],
  ['Data pipeline',3,[['analytics',1],['analytics',2],['storage',2]]],
  ['RAG chatbot',3,[['ai',1],['storage',1],['identity',2]]],
  ['Model playground',3,[['ai',0],['storage',1],['identity',0]]],
  ['Edge personalisation',4,[['edge',2],['edge',1],['identity',0]]],
  ['3-tier web app (ECS)',3,[['compute',2],['database',2],['edge',1]]],
  ['ML workbench',3,[['analytics',3],['storage',2],['compute',1]]],
  ['Caching layer',3,[['database',3],['compute',1],['network',1]]],
  ['AI agent',4,[['ai',2],['database',1],['security',2]],'workloads'],
  ['3-tier web app (EKS)',4,[['compute',3],['database',2],['network',3],['observability',3]],'workloads'],
  ['BI dashboard',4,[['analytics',4],['analytics',2],['identity',1]],'workloads'],
  ['Hybrid network',4,[['network',4],['network',3],['security',3]],'infra'],
  ['Serverless API',5,[['compute',4],['database',1],['identity',2],['edge',1]],'workloads'],
  ['Data lakehouse',5,[['database',4],['analytics',2],['storage',4]],'workloads'],
  ['Agentic platform',5,[['ai',3],['ai',4],['identity',4],['security',2]],'workloads'],
  ['Global application',5,[['edge',4],['edge',3],['compute',1],['observability',1]],'workloads'],
  ['Zero trust',6,[['identity',4],['security',3],['security',4],['identity',3]],'workloads'],
  ['Ops command centre',5,[['observability',4],['observability',2],['identity',1]],'workloads'],
  ['Disaster recovery',6,[['storage',3],['database',2],['network',4],['storage',4]],'infra']
];
/* Small blueprints used only by campaign chapters, so the trials' balance is untouched. */
const CHAPTER_BLUEPRINTS = [
  ['Lab network',1,[['network',0],['network',1]]],
  ['Two-AZ network',1,[['network',1],['network',1]]],
  ['Web server',1,[['compute',1],['network',1]]]
];
const bpByName = n => BLUEPRINTS.find(b=>b[0]===n) || CHAPTER_BLUEPRINTS.find(b=>b[0]===n);

/* Chapter goals and stars, as checklists the UI can show and the verifier can recompute. */
function goalList(s){
  const g=MODES[s.mode].goal; if(!g) return [];
  const out=[];
  if(g.deliveries) out.push({label:`Ship ${g.deliveries} request${g.deliveries>1?'s':''}`, have:Math.min(s.stats.delivered,g.deliveries), need:g.deliveries});
  if(g.cl) out.push({label:`Upgrade a stack to CDK L${g.cl}`, have:Math.min(maxCl(s),g.cl)>=g.cl?1:0, need:1});
  (g.reach||[]).forEach(([c,l])=>out.push({label:`Build a ${CHAINS[c].items[l][1]}`, have:(s.made[c]??-1)>=l?1:0, need:1}));
  if(g.decoms) out.push({label:`Decommission a tier-5 service`, have:Math.min(s.stats.decoms,g.decoms), need:g.decoms});
  return out.map(o=>({...o, done:o.have>=o.need}));
}
const maxCl = s => Math.max(1,...s.accounts.flatMap(a=>a.board.filter(it=>it&&it.gen).map(g=>g.cl)));
const goalMet = s => { const l=goalList(s); return l.length>0 && l.every(o=>o.done); };
function starList(s){
  const m=MODES[s.mode]; if(!m.chapter) return [];
  const st=m.stars||{}, done=!!s.done, out=[{label:'Complete the chapter', got:done}];
  if(st.maxSpent!=null) out.push({label:`Use ${st.maxSpent} energy or less`, got:done&&s.stats.spent<=st.maxSpent});
  if(st.minScore!=null) out.push({label:`Score ${st.minScore} or more`, got:done&&s.score>=st.minScore});
  if(st.maxMs!=null) out.push({label:`Finish within ${Math.round(st.maxMs/1000)} seconds`, got:done&&s.ts<=st.maxMs});
  return out;
}

/* ---------- RNG ---------- */
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function hashSeed(str){let h=1779033703^str.length;for(let i=0;i<str.length;i++){h=Math.imul(h^str.charCodeAt(i),3432918353);h=h<<13|h>>>19;}return h>>>0;}
const pick=(a,r)=>a[Math.floor(r()*a.length)];

/* ---------- helpers ---------- */
const xpNeed=s=>100+(s.level-1)*80;
const sellPrice=lv=>2*Math.pow(3,lv);
const itemDef=it=>CHAINS[it.chain].items[it.lvl];
const findItem=(board,chain,lvl,skip=[])=>board.findIndex((it,i)=>it&&!it.gen&&it.chain===chain&&it.lvl===lvl&&!skip.includes(i));
const orgHas=(s,chain,lvl)=>s.accounts.some(a=>findItem(a.board,chain,lvl)>=0);
const ouMult=(s,ou)=>s.scps[ou]&&OUS[ou].scp?OUS[ou].scp.mult:OUS[ou].mult;
const ouRule=(s,ou)=>s.scps[ou]&&OUS[ou].scp?OUS[ou].scp.rule:OUS[ou].rule;
const vendCost=s=>150*s.accounts.length;
const tierUnlocked=(s,lvl)=>lvl===1||!MODES[s.mode].tiers||!!s.tiers[lvl];
const stackUnlocked=(s,type)=>tierUnlocked(s,STACK_TIER[type]);
const nextTier=s=>{for(const l of [2,3,4])if(!s.tiers[l])return l;return null;};
const deliveryMult=(s,acc,o)=>ouMult(s,acc.ou)*(MODES[s.mode].tiers?TIERS[bpTier(o.reqs)].bonus:1);
const agentFor=(s,type,kind)=>Object.entries(AGENTS).some(([k,a])=>s.hired[k]&&a[kind]&&a.stacks.includes(type));
function hasAll(board,o){const used=[];for(const r of o.reqs){const i=findItem(board,r.chain,r.lvl,used);if(i<0)return false;used.push(i);}return true;}
function guardrailBlock(s,acc,o){
  if(o.ou&&acc.ou!==o.ou)return `Deliver from a ${OUS[o.ou].name.replace(' OU','')} account`;
  if(acc.ou==='workloads'){
    if(findItem(acc.board,'security',2)<0)return 'Guardrail: KMS key required on this board';
    if(s.scps.workloads&&findItem(acc.board,'observability',2)<0)return 'SCP: CloudTrail required on this board';
  }
  return null;
}
function allowedIn(s,acc,it){
  if(acc.ou==='infra'){
    if(it.gen?it.gen==='app':it.chain==='compute')return false;
    if(s.scps.infra&&!it.gen&&it.chain==='network'&&it.lvl===2)return false;
  }
  return true;
}
function nearestEmpty(board,from){
  const r0=Math.floor(from/COLS),c0=from%COLS;let best=-1,bd=99;
  board.forEach((it,i)=>{if(it)return;const d=Math.abs(Math.floor(i/COLS)-r0)+Math.abs(i%COLS-c0);if(d<bd){bd=d;best=i;}});
  return best;
}
const canDeliver=(s,acc,o)=>hasAll(acc.board,o)&&!guardrailBlock(s,acc,o);
function anyDeliverable(s){return s.orders.some(o=>s.accounts.some(a=>canDeliver(s,a,o)));}
/* Is there a legal merge left anywhere in the org? */
function anyMerge(s){
  return s.accounts.some(a=>{const seen=new Set();
    return a.board.some(it=>{if(!it||it.gen||it.lvl>=4)return false;
      const k=`${it.chain}:${it.lvl}`;if(seen.has(k))return true;seen.add(k);return false;});});
}
function anyDecom(s){return allowed(s,'decommission')&&s.accounts.some(a=>a.board.some(it=>it&&!it.gen&&it.lvl>=4));}
function isOver(s){
  const m=MODES[s.mode];
  if(s.done)return 'goal';
  if(m.limit!=null&&s.ts>=m.limit)return 'time';
  /* Out of energy with no move left that could earn more: no delivery, no merge,
     nothing to retire, and not enough coins for the next (escalating) pack. */
  const canBuy=allowed(s,'buy')&&s.coins>=packPrice(s);
  if(!m.autoMs&&s.energy<=0&&!anyDeliverable(s)&&!anyMerge(s)&&!anyDecom(s)&&!canBuy)return 'energy';
  return null;
}

/* ---------- state ---------- */
function newAccount(s,ou){
  const n=s.accounts.filter(a=>a.ou===ou).length+1;
  const a={ou,name:`${OUS[ou].prefix}-${String(n).padStart(2,'0')}`,board:new Array(COLS*OUS[ou].rows).fill(null)};
  s.accounts.push(a);return a;
}
function nextOrder(s){
  const m=MODES[s.mode], pos=s.qpos++, cap=1+Math.floor(pos/3);
  let bp;
  if(m.orders&&pos<m.orders.length)bp=bpByName(m.orders[pos]);
  else {
    const avail=m.pool?m.pool.map(bpByName):BLUEPRINTS.filter(b=>!m.tiers||b[2].every(r=>tierUnlocked(s,chainTier(r[0]))));
    let pool=avail.filter(b=>b[1]<=cap&&b[1]>=Math.max(1,cap-2)&&!s.lastNames.includes(b[0]));
    if(!pool.length)pool=avail.filter(b=>b[1]<=cap);
    if(!pool.length)pool=avail;
    bp=pick(pool,s.rng.orders);
  }
  const who=pick(CUSTOMERS,s.rng.orders), reqs=bp[2].map(([chain,lvl])=>({chain,lvl}));
  s.lastNames=[...s.lastNames,bp[0]].slice(-3);
  return {name:bp[0],who,reqs,ou:bp[3]||null,
    coins:Math.round(reqs.reduce((t,r)=>t+12*Math.pow(3,r.lvl),0)*1.2),
    xp:reqs.reduce((t,r)=>t+15*(r.lvl+1),0),
    energy:reqs.reduce((t,r)=>t+(r.lvl+1)*2,0)};
}
function create(seed,mode){
  if(!MODES[mode])throw new Error('unknown mode '+mode);
  const m=MODES[mode];
  if(m.seed)seed=m.seed;   /* chapters are the same for everyone */
  const s={seed,mode,ts:0,lastTick:-Infinity,lastAuto:-Infinity,accounts:[],coins:0,energy:m.budget,xp:0,level:1,score:0,
    orders:[],qpos:0,lastNames:[],hired:{},scps:{},tiers:{},reached:{},buys:0,ticks:0,won:false,done:false,
    made:{},script:{},stats:{spawns:0,spawnBy:{},merges:0,delivered:0,decoms:0,skips:0,sells:0,upgrades:0,spent:0},
    rng:{orders:mulberry32(hashSeed(seed+':orders'))},events:[]};
  for(const k of Object.keys(STACKS))s.rng[k]=mulberry32(hashSeed(seed+':'+k));
  const sb=newAccount(s,'sandbox');
  if(m.chapter)m.preDeploy.forEach((t,i)=>{sb.board[[1,5,3][i]]={gen:t,cl:1};});
  else if(m.preDeploy)m.preDeploy.forEach((t,i)=>{sb.board[i]={gen:t,cl:1};});
  else {sb.board[1]={gen:'net',cl:1};sb.board[5]={gen:'app',cl:1};}
  for(let i=0;i<m.orderSlots;i++)s.orders.push(nextOrder(s));
  return s;
}
/* Chapters keep their energy budgets exact, so a level-up there is just a title. */
function gainXp(s,n){s.xp+=n;while(s.xp>=xpNeed(s)){s.xp-=xpNeed(s);s.level++;
  if(MODES[s.mode].chapter){s.events.push(`Architect level ${s.level}`);continue;}
  s.energy=Math.min(MODES[s.mode].cap,s.energy+25);s.events.push(`Architect level ${s.level}: +25 energy, new blueprints`);}}
function spawnP(s,g){const p=[...CL[g.cl].p];if(agentFor(s,g.gen,'deploy')){const sh=Math.min(.25,p[0]);p[0]-=sh;p[1]+=sh;}return p;}
const noteMade=(s,it)=>{if((s.made[it.chain]??-1)<it.lvl)s.made[it.chain]=it.lvl;return it;};
function rollItem(s,acc,type,p){
  const st=STACKS[type],rng=s.rng[type],sc=MODES[s.mode].script&&MODES[s.mode].script[type];
  /* A chapter's scripted opening comes first; after that the seeded stream takes over. */
  if(sc){const i=s.script[type]||0;if(i<sc.length){s.script[type]=i+1;return noteMade(s,{chain:sc[i][0],lvl:sc[i][1]});}}
  for(let t=0;t<6;t++){const r=rng(),lvl=r<p[0]?0:r<p[0]+p[1]?1:2,it={chain:pick(st.chains,rng),lvl};if(allowedIn(s,acc,it))return noteMade(s,it);}
  return noteMade(s,{chain:st.chains[0],lvl:0});
}
function mergeInto(s,board,from,to){
  const a=board[from];board[to]={chain:a.chain,lvl:a.lvl+1};board[from]=null;
  noteMade(s,board[to]);s.stats.merges++;
  gainXp(s,10*(a.lvl+1));
  if(board[to].lvl===4&&!s.reached[a.chain]){s.reached[a.chain]=true;s.coins+=50;s.score+=100;
    s.events.push(`First ${itemDef(board[to])[1]} in the org: +100 pts`);}
}
function checkWin(s){
  if(s.won)return;
  if(Object.keys(CHAINS).every(c=>s.reached[c])){s.won=true;s.coins+=1000;s.score+=1000;s.events.push('Well-Architected across the org! +1000 pts');}
}

/* ---------- actions ----------
   Every action carries ts (ms since match start). Returns {ok, msg, changed:[[acc,idx],...]}.
   On !ok, state is unchanged. Rejected actions must not be logged. */
const fail=msg=>({ok:false,msg,changed:[]});
function apply(s,a){
  if(typeof a.ts!=='number'||a.ts<s.ts)return fail('Bad timestamp');
  const m=MODES[s.mode];
  if(s.done)return fail('Chapter complete');
  if(m.limit!=null&&a.ts>m.limit)return fail('Time is up');
  if(!allowed(s,a.t))return fail(ALL_VERBS.includes(a.t)?'Not available in this chapter':'Unknown action '+a.t);
  const acc=a.acc!=null?s.accounts[a.acc]:null;
  if(a.acc!=null&&!acc)return fail('No such account');
  const b=acc&&acc.board, changed=[];
  let msg='';
  switch(a.t){
    case 'spawn':{
      const g=b&&b[a.idx];if(!g||!g.gen)return fail('Not a stack');
      if(s.energy<=0)return fail('Out of energy. Deliver an architecture to earn more.');
      const slot=nearestEmpty(b,a.idx);if(slot<0)return fail('Board is full. Merge, sell or share something.');
      s.energy--;s.stats.spent++;s.stats.spawns++;s.stats.spawnBy[g.gen]=(s.stats.spawnBy[g.gen]||0)+1;
      b[slot]=rollItem(s,acc,g.gen,spawnP(s,g));changed.push([a.acc,slot]);gainXp(s,1);break;}
    case 'move':{
      if(!b||a.from===a.to)return fail('No move');
      const x=b[a.from],y=b[a.to];if(!x||a.to<0||a.to>=b.length)return fail('Nothing to move');
      if(!y){b[a.to]=x;b[a.from]=null;}
      else if(!x.gen&&!y.gen&&x.chain===y.chain&&x.lvl===y.lvl){
        if(x.lvl>=4)return fail('Already the top tier of this chain');
        mergeInto(s,b,a.from,a.to);changed.push([a.acc,a.to]);msg=itemDef(b[a.to])[1];
      } else {b[a.to]=x;b[a.from]=y;}
      break;}
    case 'deliver':{
      const o=s.orders[a.slot];if(!o||!acc)return fail('No such order');
      const block=guardrailBlock(s,acc,o);if(block)return fail(block);
      if(!hasAll(b,o))return fail('Missing services');
      const used=[];for(const r of o.reqs)used.push(findItem(b,r.chain,r.lvl,used));
      used.forEach(i=>b[i]=null);
      const pay=Math.round(o.coins*deliveryMult(s,acc,o));
      s.coins+=pay;s.score+=pay;s.energy=Math.min(m.cap,s.energy+o.energy);s.stats.delivered++;gainXp(s,o.xp);
      msg=`${o.name} shipped from ${acc.name}: +${pay} pts, +${o.energy} energy`;
      s.orders[a.slot]=nextOrder(s);break;}
    case 'skip':{
      if(!s.orders[a.slot])return fail('No such order');
      if(s.coins<SKIP_COST)return fail(`Skipping costs ${SKIP_COST} coins`);
      s.coins-=SKIP_COST;s.stats.skips++;s.orders[a.slot]=nextOrder(s);break;}
    case 'decommission':{
      /* Tier-5 services are terminal: they cannot merge and few blueprints want them.
         Retiring one frees the cell and converts it back into coins and energy. */
      const it=b&&b[a.idx];if(!it||it.gen||it.lvl<4)return fail('Only a tier-5 service can be decommissioned');
      b[a.idx]=null;s.coins+=DECOM_COINS;s.stats.decoms++;
      msg=`${itemDef(it)[1]} decommissioned: +${DECOM_COINS} coins`;break;}
    case 'sell':{
      const it=b&&b[a.idx];if(!it||it.gen)return fail('Nothing to sell');
      s.coins+=sellPrice(it.lvl);s.stats.sells++;b[a.idx]=null;break;}
    case 'buy':{
      const price=packPrice(s);
      if(s.coins<price)return fail(`Need ${price} coins`);
      s.coins-=price;s.buys++;s.energy=Math.min(m.cap,s.energy+ENERGY_PACK);break;}
    case 'upgrade':{
      const g=b&&b[a.idx];if(!g||!g.gen||g.cl>=3)return fail('Cannot upgrade');
      const cost=CL_COST[g.cl+1];if(s.coins<cost)return fail(`Need ${cost} coins`);
      s.coins-=cost;g.cl++;s.stats.upgrades++;changed.push([a.acc,a.idx]);msg=`${STACKS[g.gen].name} upgraded to ${CL[g.cl].name}`;break;}
    case 'share':{
      const it=b&&b[a.idx],dst=s.accounts[a.to];if(!it||it.gen||!dst||dst===acc)return fail('Cannot share that');
      if(!allowedIn(s,dst,it))return fail(`Guardrail: ${itemDef(it)[1]} is denied in ${dst.name}`);
      if(s.energy<=0)return fail('Sharing via RAM costs 1 energy');
      const slot=nearestEmpty(dst.board,Math.floor(dst.board.length/2));if(slot<0)return fail(`${dst.name} board is full`);
      s.energy--;s.stats.spent++;dst.board[slot]=it;b[a.idx]=null;changed.push([a.to,slot]);msg=`${itemDef(it)[1]} shared to ${dst.name}`;break;}
    case 'vend':{
      if(!OUS[a.ou]||a.ou==='sandbox')return fail('No such OU');
      if(s.accounts.length>=MAX_ACCOUNTS)return fail('Account limit reached');
      const cost=vendCost(s);if(s.coins<cost)return fail(`Need ${cost} coins`);
      s.coins-=cost;const na=newAccount(s,a.ou);msg=`Account Factory vended ${na.name}`;break;}
    case 'stack':{
      if(!b||!STACKS[a.type])return fail('No such stack');
      if(!stackUnlocked(s,a.type))return fail(`${TIERS[STACK_TIER[a.type]].name} level is locked`);
      if(m.stacks&&!m.stacks.includes(a.type))return fail('That stack is not part of this chapter');
      if(!allowedIn(s,acc,{gen:a.type}))return fail('Guardrail: App stacks are denied in this OU');
      const cost=b.some(it=>it&&it.gen)?STACK_COST:0;if(s.coins<cost)return fail(`Need ${cost} coins`);
      const slot=b.indexOf(null);if(slot<0)return fail('Board is full');
      s.coins-=cost;b[slot]={gen:a.type,cl:1};changed.push([a.acc,slot]);break;}
    case 'scp':{
      const def=OUS[a.ou]&&OUS[a.ou].scp;if(!def||s.scps[a.ou])return fail('No SCP to attach');
      if(!s.accounts.some(x=>x.ou===a.ou))return fail('No account in that OU');
      if(s.coins<SCP_COST)return fail(`Need ${SCP_COST} coins`);
      s.coins-=SCP_COST;s.scps[a.ou]=true;msg=`SCP "${def.name}" attached to ${OUS[a.ou].name}`;break;}
    case 'hire':{
      const ag=AGENTS[a.k];if(!ag||s.hired[a.k])return fail('Cannot hire');
      if(!unlockFns[a.k](s))return fail(ag.lock);
      if(s.coins<ag.cost)return fail(`Need ${ag.cost} coins`);
      s.coins-=ag.cost;s.hired[a.k]=true;msg=`${ag.name} joined the team`;break;}
    case 'unlock':{
      if(!m.tiers)return fail('Not this game mode');
      const lvl=a.lvl,def=TIERS[lvl];
      if(!def||lvl===1||s.tiers[lvl])return fail('Nothing to unlock');
      if(nextTier(s)!==lvl)return fail(`Unlock ${TIERS[nextTier(s)].name} first`);
      if(s.coins<def.cost)return fail(`Need ${def.cost} coins`);
      s.coins-=def.cost;s.tiers[lvl]=true;msg=`${def.name} unlocked: ${def.stacks.map(t=>STACKS[t].name).join(' and ')}`;break;}
    case 'auto':{
      /* Lightning kickoff cadence: every stack on every board deploys once, free. */
      if(!m.autoMs)return fail('Not this game mode');
      if(a.ts-s.lastAuto<m.autoMs)return fail('Auto-deploy is not due');
      s.lastAuto=a.ts;
      s.accounts.forEach((ac,ai)=>{const bb=ac.board;
        bb.forEach((g,i)=>{if(!g||!g.gen)return;const slot=nearestEmpty(bb,i);if(slot<0)return;
          bb[slot]=rollItem(s,ac,g.gen,spawnP(s,g));changed.push([ai,slot]);});});
      break;}
    case 'tick':{
      /* Agent work is time-gated, never energy-gated. The verifier enforces the spacing. */
      if(a.ts-s.lastTick<TICK_MS)return fail('Agents are still working');
      if(!Object.keys(s.hired).length)return fail('No agents hired');
      if(m.maxTicks&&s.ticks>=m.maxTicks)return fail('Your agents have finished for the day');
      s.lastTick=a.ts;s.ticks++;
      for(const [k,ag] of Object.entries(AGENTS)){
        if(!s.hired[k])continue;
        if(ag.deploy){outerD:for(let ai=0;ai<s.accounts.length;ai++){const bb=s.accounts[ai].board;
          for(let i=0;i<bb.length;i++){const g=bb[i];if(!g||!g.gen||!ag.stacks.includes(g.gen))continue;
            const slot=nearestEmpty(bb,i);if(slot<0)continue;
            bb[slot]=rollItem(s,s.accounts[ai],g.gen,spawnP(s,g));changed.push([ai,slot]);
            s.events.push(`${ag.name} deployed ${itemDef(bb[slot])[1]} in ${s.accounts[ai].name}`);break outerD;}}}
        if(ag.merge){const chains=ag.stacks.flatMap(st=>STACKS[st].chains);
          outerM:for(let ai=0;ai<s.accounts.length;ai++){const bb=s.accounts[ai].board;
          for(let i=0;i<bb.length;i++){const it=bb[i];if(!it||it.gen||!chains.includes(it.chain)||it.lvl>=4)continue;
            const j=findItem(bb,it.chain,it.lvl,[i]);if(j<0)continue;
            mergeInto(s,bb,i,j);changed.push([ai,j]);
            s.events.push(`${ag.name} merged ${itemDef(bb[j])[1]} in ${s.accounts[ai].name}`);break outerM;}}}
      }
      break;}
    default:return fail('Unknown action '+a.t);
  }
  s.ts=a.ts;checkWin(s);
  if(m.chapter&&!s.done&&goalMet(s)){s.done=true;s.events.push('Chapter complete');}
  return {ok:true,msg,changed};
}

/* Replay a full run. Returns {ok, score, rejected:[{i,action,msg}]} — any rejected action invalidates the run. */
function replay(seed,mode,actions){
  const s=create(seed,mode);const rejected=[];
  actions.forEach((a,i)=>{const r=apply(s,a);if(!r.ok)rejected.push({i,action:a,msg:r.msg});});
  return {ok:rejected.length===0,score:s.score,level:s.level,ts:s.ts,rejected,state:s};
}

return {CAMPAIGN,CHAPTER_IDS,ALL_VERBS,allowed,goalList,starList,goalMet,maxCl,bpByName,COLS,MODES,TIERS,STACK_TIER,DECOM_COINS,packPrice,anyMerge,CHAINS,STACKS,STACK_GLYPH,CL,CL_COST,AGENTS,AGENT_GLYPH,OUS,BLUEPRINTS,STACK_COST,SCP_COST,ENERGY_PRICE,ENERGY_PACK,SKIP_COST,TICK_MS,MAX_ACCOUNTS,
  create,apply,replay,isOver,unlockFns,xpNeed,sellPrice,itemDef,findItem,orgHas,ouMult,ouRule,vendCost,guardrailBlock,allowedIn,hasAll,canDeliver,
  chainTier,bpTier,tierUnlocked,stackUnlocked,nextTier,deliveryMult};
});
