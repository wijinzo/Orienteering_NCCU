import { randomUUID, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createApp } from '../server/app.js';
import { StorageError } from '../server/repository.js';

export const testConfig = {
  activityId: 'test-activity', inviteCode: 'campus-test',
  tokenSecret: 'test-only-secret-'.repeat(4), ttlDays: 7,
};

// Test double only. Production always uses Supabase.
export function memoryRepository() {
  const players = new Map(), progress = new Map();
  const devices = new Map();
  let nextNumber = 0;
  const stats = { login: 0, saves: 0 };
  let unavailable = false;
  const check = () => { if (unavailable) throw new StorageError('資料庫暫時無法使用。'); };
  return {
    async register(team, hash) {
      check();
      const previous = devices.get(hash);
      if (previous && previous.team !== team) return { error: '此裝置已加入其他隊伍。' };
      const code = previous?.code ?? `${String(team).padStart(2, '0')}-${String(++nextNumber).padStart(3, '0')}`;
      const result = await this.login(code);
      devices.set(hash, { team, code });
      return { ...result, team: null };
    },
    async teamAction() { check(); return { team: null }; },
    stats, setUnavailable(value) { unavailable = value; },
    async login(code) {
      check(); stats.login += 1;
      let player = [...players.values()].find((row) => row.player_code === code);
      if (!player) {
        player = { id: randomUUID(), player_code: code, created_at: new Date().toISOString(), last_login_at: new Date().toISOString() };
        players.set(player.id, player);
        progress.set(player.id, { current_checkpoint: null, completed_checkpoints: [], choices: {}, updated_at: new Date().toISOString() });
      }
      return structuredClone({ player, progress: progress.get(player.id) });
    },
    async getPlayer(id) { check(); return structuredClone(players.get(id) ?? null); },
    async getProgress(id) { check(); return structuredClone(progress.get(id)); },
    async saveProgress(id, value) {
      check(); stats.saves += 1;
      const row = { ...structuredClone(value), updated_at: new Date().toISOString() };
      progress.set(id, row); return structuredClone(row);
    },
  };
}

export async function startTestServer(t, config = {}) {
  const repository = memoryRepository();
  const server = createApp({ config: {...testConfig,...config}, repository }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  const url = `http://127.0.0.1:${server.address().port}`;
  async function request(path, { token, body, method = 'GET' } = {}) {
    const response = await fetch(url + path, {
      method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await response.json(); return { status: response.status, data, headers: response.headers };
  }
  const deviceKeys = new Map();
  const login = (device = '01') => {
    if (!deviceKeys.has(device)) deviceKeys.set(device, randomBytes(32).toString('hex'));
    return request('/api/auth/login', { method: 'POST', body: { team_number: 1, device_key: deviceKeys.get(device), invite_code: testConfig.inviteCode } });
  };
  return { repository, url, request, login };
}
