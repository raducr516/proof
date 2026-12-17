import { readFileSync, writeFileSync, renameSync } from 'node:fs';

function load(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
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
    const task = { id, title, done: false, createdAt: new Date().toISOString() };
    this.tasks.push(task);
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
