// CloudMerge verifier. POST /runs replays the action log against the seed with the same engine the browser uses;
// only a clean replay whose score matches the claim is written. GET /leaderboard?seed=&mode= returns the top runs.
import {createRequire} from 'node:module';
import {DynamoDBClient} from '@aws-sdk/client-dynamodb';
import {DynamoDBDocumentClient, PutCommand, QueryCommand} from '@aws-sdk/lib-dynamodb';
const require = createRequire(import.meta.url);
const Engine = require('./engine.js');

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const TABLE = process.env.TABLE_NAME;
const MAX_ACTIONS = 5000;
const CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'};
const reply = (status, body) => ({statusCode: status, headers: {'Content-Type': 'application/json', ...CORS}, body: JSON.stringify(body)});

export const handler = async (event) => {
  const method = event.requestContext?.http?.method, path = event.rawPath || '';
  if (method === 'OPTIONS') return reply(204, {});
  if (method === 'POST' && path.endsWith('/runs')) return verify(event);
  if (method === 'GET' && path.endsWith('/leaderboard')) return leaderboard(event);
  return reply(404, {error: 'not found'});
};

function validateShape(run) {
  if (!run || typeof run.seed !== 'string' || run.seed.length > 64) return 'bad seed';
  if (!Engine.MODES[run.mode]) return 'bad mode';
  if (!Array.isArray(run.actions) || run.actions.length > MAX_ACTIONS) return 'bad actions';
  if (typeof run.score !== 'number') return 'bad score';
  // timestamps must be monotonic; the engine also enforces this and the time limit, but fail fast here
  let last = -1;
  for (const a of run.actions) { if (typeof a.ts !== 'number' || a.ts < last) return 'timestamps not monotonic'; last = a.ts; }
  return null;
}

async function verify(event) {
  let run; try { run = JSON.parse(event.body || '{}'); } catch { return reply(400, {verified: false, reason: 'invalid json'}); }
  const shape = validateShape(run); if (shape) return reply(400, {verified: false, reason: shape});
  const r = Engine.replay(run.seed, run.mode, run.actions);
  if (!r.ok) return reply(422, {verified: false, reason: `action ${r.rejected[0].i} rejected: ${r.rejected[0].msg}`});
  if (r.score !== run.score) return reply(422, {verified: false, reason: `score mismatch: replay ${r.score}, claimed ${run.score}`});
  const player = String(run.player || 'anon').slice(0, 24);
  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await ddb.send(new PutCommand({TableName: TABLE, Item: {
    pk: `${r.state.seed}#${run.mode}`,   // chapters pin their own seed, so key by the seed the replay actually used
    sk: `${String(999999 - r.score).padStart(6, '0')}#${runId}`,   // ascending sort key = descending score
    player, score: r.score, level: r.level, actions: run.actions.length, durationMs: r.ts,
    submittedAt: new Date().toISOString(), log: JSON.stringify(run.actions)
  }}));
  return reply(200, {verified: true, score: r.score, level: r.level, runId});
}

async function leaderboard(event) {
  const q = event.queryStringParameters || {};
  if (!q.seed || !Engine.MODES[q.mode]) return reply(400, {error: 'seed and mode required'});
  const res = await ddb.send(new QueryCommand({TableName: TABLE, KeyConditionExpression: 'pk = :pk',
    ExpressionAttributeValues: {':pk': `${q.seed}#${q.mode}`}, Limit: 20,
    ProjectionExpression: 'player, score, #l, actions, durationMs, submittedAt', ExpressionAttributeNames: {'#l': 'level'}}));
  return reply(200, {seed: q.seed, mode: q.mode, entries: res.Items || []});
}
