import fs from 'node:fs';

const FILE = new URL('./data.json', import.meta.url);

function load() {
  if (!fs.existsSync(FILE)) return { reports: [], deals: [], subscribers: [], shops: [] };
  const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  if (!Array.isArray(data.shops)) data.shops = [];
  return data;
}

export const db = load();

export function save() {
  const json = JSON.stringify(db, null, 2);
  const tmp = new URL('./data.json.tmp', import.meta.url);
  fs.writeFileSync(tmp, json);
  try {
    fs.renameSync(tmp, FILE);
  } catch (err) {
    if (err.code === 'EPERM' || err.code === 'EBUSY') {
      fs.writeFileSync(FILE, json);
      try {
        fs.unlinkSync(tmp);
      } catch {}
    } else {
      throw err;
    }
  }
}
