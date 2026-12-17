import { readFileSync, writeFileSync, renameSync } from 'node:fs';

function load(file) {
  try {
    // Tasks saved before updatedAt existed report their creation time.
    return JSON.parse(readFileSync(file, 'utf8')).map(task => ({ ...task, updatedAt: task.updatedAt ?? task.createdAt }));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

// The current time, but always after `previous`, so two quick edits never share a timestamp.
function stamp(previous) {
  return new Date(Math.max(Date.now(), (Date.parse(previous) || 0) + 1)).toISOString();
}

export class Store {
  constructor(file) {
    this.file = file;
    this.tasks = load(file);
  }

  all() {
    return this.tasks;
  }

  get(id) {
    return this.tasks.find(task => task.id === id);
  }

  add(title) {
    const id = this.tasks.reduce((max, task) => Math.max(max, task.id), 0) + 1;
    const now = new Date().toISOString();
    const task = { id, title, done: false, createdAt: now, updatedAt: now };
    this.tasks.push(task);
    this.save();
    return task;
  }

  update(id, changes) {
    const task = this.get(id);
    Object.assign(task, changes, { updatedAt: stamp(task.updatedAt) });
    this.save();
    return task;
  }

  remove(id) {
    const task = this.get(id);
    this.tasks = this.tasks.filter(t => t !== task);
    this.save();
    return task;
  }

  save() {
    writeFileSync(`${this.file}.tmp`, JSON.stringify(this.tasks, null, 2));
    renameSync(`${this.file}.tmp`, this.file);
  }
}
