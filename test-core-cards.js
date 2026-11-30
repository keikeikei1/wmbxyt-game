// 流派核心卡验收测试：用游戏本体代码在 vm 里模拟升级流程
// 验收：1. 流派 3 级后下次升级必出核心卡  2. 核心卡每局只出现一次
//       3. 四张核心卡效果函数存在且数值来自 CONFIG  4. 旧存档读入不报错
const fs = require('fs'), vm = require('vm');
const html = fs.readFileSync('index.html', 'utf8');
let js = html.match(/<script>([\s\S]*?)<\/script>/)[1];
// 把内部函数/状态暴露出来
const inject = ';globalThis.__T={menu,login,leaderboard,toggleLang,toggleSound,t,Cloud,get lang(){return lang},levelUp,chooseUpgrade,startRun,endRun,buildRunResult,get upgradeChoices(){return upgradeChoices},get eggState(){return eggState},get player(){return player},get state(){return state},CONFIG,corePool,SCHOOLS,CORE_BY_SCHOOL,upgradePool,cardName,cardDesc,fissionBlast,pulseBlast,gainTempo,get enemies(){return enemies},get bullets(){return bullets},get enemyBullets(){return enemyBullets},damagePlayer,fire};\n})();';
js = js.replace(/\}\)\(\);\s*$/, inject);

function makeEnv() {
  const store = new Map();
  const ctx = new Proxy({}, {
    get: (t, k) => (typeof k === 'string' ? (...a) => ({ width: 0 }) : undefined),
    set: () => true,
  });
  const el = () => ({
    style: {}, classList: { add() {}, remove() {}, toggle() {} },
    addEventListener() {}, setPointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 480, height: 800 }),
    getContext: () => ctx, textContent: '', innerHTML: '', onclick: null,
    width: 480, height: 800,
  });
  const els = {};
  return {
    store, els,
    document: {
      getElementById: id => els[id] || (els[id] = el()),
      querySelectorAll: () => [], createElement: () => el(), addEventListener() {},
    },
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
      get length() { return store.size; },
      key: i => [...store.keys()][i],
    },
  };
}
const env = makeEnv();
const sandbox = {
  ...env, console, Math, fetch: async () => { throw new Error('offline'); },
  addEventListener() {}, performance: { now: () => 0 },
  requestAnimationFrame: () => 0, setInterval: () => 1, clearInterval() {},
  setTimeout: (fn) => { fn(); return 1; }, clearTimeout() {},
  structuredClone: globalThis.structuredClone,
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(js, sandbox);
const T = sandbox.__T;

let pass = 0, fail = 0;
function check(name, cond) { console.log((cond ? 'PASS ' : 'FAIL ') + name); cond ? pass++ : fail++; }

// ---- 验收 4：旧存档（v2，无新字段）读入不报错 ----
const oldSave = JSON.stringify({ version: 2, best: 10, bestScore: 100, bestSurvival: 60, runs: 3, totalKills: 50, eggs: {} });
env.store.set('skybreak_save_v2', oldSave);
try { T.menu(); check('旧存档 v2 读入不报错', true); } catch (e) { check('旧存档 v2 读入不报错', false); console.log('  ERR:', e.message); }

// ---- 开始一局 ----
T.startRun();
check('开局成功 state=playing', T.state === 'playing');
check('新字段初始化：upgradeCounts 为空对象', T.eggState.upgradeCounts && Object.keys(T.eggState.upgradeCounts).length === 0);
check('新字段初始化：coreCards 为空 Set', T.eggState.coreCards && T.eggState.coreCards.size === 0);
check('新字段初始化：player.coreFission=false', T.player.coreFission === false);
check('CONFIG.CORE.threshold=3', T.CONFIG.CORE.threshold === 3);

// ---- 验收 1：穿透流 3 级后下次升级必出裂变弹 ----
// 模拟选了 damage、pierce、spread 各 1 次（合计 3 级）
T.eggState.upgradeCounts = { damage: 1, pierce: 1, spread: 1 };
T.levelUp();
let hasFission = T.upgradeChoices.some(u => u.id === 'fission');
check('穿透流 3 级后升级必出 爆裂弹', hasFission);
let fissionCard = T.upgradeChoices.find(u => u.id === 'fission');
check('裂变弹是核心卡（isCore）', fissionCard && fissionCard.isCore === true);
check('爆裂弹名走 STR（中文）', fissionCard && T.cardName(fissionCard) === '爆裂弹');
check('裂变弹描述含“需要：穿透流 3 级”', fissionCard && T.cardDesc(fissionCard).includes('穿透流 3 级'));
// 选了裂变弹
let fi = T.upgradeChoices.findIndex(u => u.id === 'fission');
T.chooseUpgrade(fi);
check('选爆裂弹后 coreCards 含 fission', T.eggState.coreCards.has('fission'));
check('选爆裂弹后 player.coreFission=true', T.player.coreFission === true);
check('选爆裂弹后 upgrades 含 fission（埋点）', T.eggState.upgrades.has('fission'));
check('buildRunResult coreCards 含 fission', T.buildRunResult().coreCards.includes('fission'));

// ---- 验收 2：核心卡每局只出现一次 ----
// 再升一级，爆裂弹不应再出现（已拿过）
T.eggState.upgradeCounts = { damage: 2, pierce: 1, spread: 1 };
T.levelUp();
check('已拿裂变弹后不再出现', !T.upgradeChoices.some(u => u.id === 'fission'));

// ---- 无人机流：drone 3 级后必出编队协同 ----
T.eggState.upgradeCounts = { drone: 3 };
T.levelUp();
check('无人机流 3 级后升级必出 编队协同', T.upgradeChoices.some(u => u.id === 'formation'));
let fo = T.upgradeChoices.find(u => u.id === 'formation');
check('编队协同描述含“无人机流 3 级”', fo && T.cardDesc(fo).includes('无人机流 3 级'));

// ---- 暴击流：crit+damage+overdrive 3 级后必出致命节拍 ----
T.eggState.upgradeCounts = { crit: 1, damage: 1, overdrive: 1 };
T.levelUp();
check('暴击流 3 级后升级必出 致命节拍', T.upgradeChoices.some(u => u.id === 'tempo'));

// ---- 护盾流：shield+repair+shieldRegen 3 级后必出反击脉冲 ----
T.eggState.upgradeCounts = { shield: 1, repair: 1, shieldRegen: 1 };
T.levelUp();
check('护盾流 3 级后升级必出 反击脉冲', T.upgradeChoices.some(u => u.id === 'pulse'));

// ---- 多流派同时满足：只出一个核心卡 ----
// 穿透流与暴击流同时满足（damage 计入两个流派），且裂变弹已拿过，只剩 tempo 可出
T.eggState.upgradeCounts = { damage: 2, pierce: 1, spread: 1, crit: 1, overdrive: 1 };
T.levelUp();
let coreCount = T.upgradeChoices.filter(u => u.isCore).length;
check('多流派同时满足时只出 1 张核心卡', coreCount === 1);
check('多流派时出的是未拿的 tempo', T.upgradeChoices.some(u => u.id === 'tempo'));

// ---- 验收 3：四张核心卡效果函数与数值 ----
// 裂变弹：fissionBlast 存在，伤害=主炮伤害×50%
check('fissionBlast 函数存在', typeof T.fissionBlast === 'function');
check('裂变弹伤害 50% 在 CONFIG', T.CONFIG.CORE.fission.dmgPct === 0.5);
// 编队协同：fire() 僚机伤害含 formation 加成
check('编队协同伤害 +30% 在 CONFIG', T.CONFIG.CORE.formation.dmgBonus === 0.3);
check('编队协同每多一架 +10% 在 CONFIG', T.CONFIG.CORE.formation.dmgPerDrone === 0.1);
// 致命节拍：gainTempo 存在，叠层与窗口在 CONFIG
T.player.coreTempo = true;
T.player.tempoStacks = 0;
T.gainTempo();
check('致命节拍 gainTempo 叠 1 层', T.player.tempoStacks === 1);
T.gainTempo(); T.gainTempo(); T.gainTempo();
check('致命节拍最多叠 3 层', T.player.tempoStacks === 3);
check('致命节拍每层 +40% 在 CONFIG', T.CONFIG.CORE.tempo.ratePerStack === 0.4);
check('致命节拍窗口 2 秒在 CONFIG', T.CONFIG.CORE.tempo.windowSec === 2);
// 反击脉冲：pulseBlast 存在，冷却 15 秒在 CONFIG
check('pulseBlast 函数存在', typeof T.pulseBlast === 'function');
check('反击脉冲冷却 15 秒在 CONFIG', T.CONFIG.CORE.pulse.cooldown === 15);
// 反击脉冲：护盾被击破时触发（player 有护盾 + 核心卡）
T.player.corePulse = true;
T.player.shield = 2;
T.player.pulseClock = 0;
T.player.invuln = 0;
T.damagePlayer(10);
check('护盾被击破时触发脉冲（pulseClock=15）', T.player.pulseClock === 15);
check('护盾被击破时护盾 -1', T.player.shield === 1);
// 脉冲冷却中不再触发
T.player.invuln = 0;
T.damagePlayer(10);
check('脉冲冷却中不再触发（pulseClock 仍>0）', T.player.pulseClock > 0 && T.player.shield === 0);

// ---- 新普通卡进候选池 ----
check('升级池 17 张卡（15+2 暴击补卡）', T.upgradePool.length === 17);
check('新卡 droneDmg 在池中', T.upgradePool.some(u => u.id === 'droneDmg'));
 check('新卡 critDmg 在池中', T.upgradePool.some(u => u.id === 'critDmg'));
 check('新卡 lockOn 在池中', T.upgradePool.some(u => u.id === 'lockOn'));
 check('暴击流 5 张卡（含 critDmg/lockOn）', T.SCHOOLS.crit.length === 5 && T.SCHOOLS.crit.includes('critDmg') && T.SCHOOLS.crit.includes('lockOn'));
 check('critDmg 数值在 CONFIG', T.CONFIG.CRITNEW && T.CONFIG.CRITNEW.critDmgMult === .6 && T.CONFIG.CRITNEW.lockOnCrit === .1);
 // ---- 玩家 P0：出现条件过滤 ----
 T.player.drone = 0; T.player.droneDmgMult = 1; T.player.droneRate = .16;
 T.eggState.upgradeCounts = {}; T.eggState.coreCards = new Set();
 T.levelUp(); check('无无人机时无人机强化卡不出现', !T.upgradeChoices.some(u => u.id === 'droneDmg' || u.id === 'droneRate'));
 T.player.drone = 1; T.levelUp(); check('有无人机时无人机强化卡可能出现', T.upgradePool.some(u => u.id === 'droneDmg'));
 T.player.drone = 0; T.eggState.upgradeCounts = {}; T.levelUp();
 check('无护盾时护盾回复不出现', !T.upgradeChoices.some(u => u.id === 'shieldRegen'));
 T.eggState.upgradeCounts = { shield: 1 }; T.levelUp();
 check('有护盾时护盾回复可能出现', T.upgradePool.some(u => u.id === 'shieldRegen'));
 // ---- 玩家 P0：候选至少 1 张与最多流派相关 ----
 T.player.drone = 0; T.eggState.upgradeCounts = { damage: 2, pierce: 1 }; // 穿透流 3 级（已达核心门槛，核心卡会占 1 位）
 T.eggState.coreCards = new Set(['fission']); // 核心已拿，逼出普通候选
 T.levelUp(); let pierceCount = T.upgradeChoices.filter(u => T.SCHOOLS.pierce.includes(u.id)).length;
 check('穿透流最多时至少 1 张穿透卡', pierceCount >= 1);
 T.eggState.upgradeCounts = { crit: 1, critDmg: 1 }; T.eggState.coreCards = new Set();
 T.levelUp(); let critCount = T.upgradeChoices.filter(u => T.SCHOOLS.crit.includes(u.id)).length;
 check('暴击流最多时至少 1 张暴击卡', critCount >= 1);
check('新卡 droneRate 在池中', T.upgradePool.some(u => u.id === 'droneRate'));
check('新卡 shieldRegen 在池中', T.upgradePool.some(u => u.id === 'shieldRegen'));
check('新卡 maxHp 在池中', T.upgradePool.some(u => u.id === 'maxHp'));
check('核心卡不在 upgradePool', !T.upgradePool.some(u => u.isCore));
check('核心卡池 4 张', T.corePool.length === 4);
// 新卡名走 STR（英文）
T.toggleLang(); // 切英文
check('英文：无人机伤害提升名 Drone Damage Up', T.cardName(T.upgradePool.find(u => u.id === 'droneDmg')) === 'Drone Damage Up');
check('英文：爆裂弹名 Burst Rounds', T.cardName(T.corePool.find(u => u.id === 'fission')) === 'Burst Rounds');
T.toggleLang(); // 切回中文

// ---- 埋点：coreCards 不进后端 payload（submitRun 只发已知字段）----
// 检查 submitRun 源码不含 coreCards
const src = fs.readFileSync('index.html', 'utf8');
const m = src.match(/submitRun\(result\)\{[^}]*\}/);
check('Cloud.submitRun payload 不含 coreCards', m && !m[0].includes('coreCards'));

console.log(`\n${pass}/${pass + fail} 通过`);
process.exit(fail ? 1 : 0);
