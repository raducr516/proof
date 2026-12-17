# tasks API

A small JSON API for a to-do list, stored in one JSON file.

    PORT=3000 DATA_FILE=tasks.json node server.js

- `GET /tasks` lists all tasks as a JSON array
- `POST /tasks` with `{"title": "..."}` creates a task (201)
- `GET /tasks/:id` returns one task
- `DELETE /tasks/:id` deletes a task (204, no body)

A task looks like `{"id": 1, "title": "Buy milk", "done": false, "createdAt": "2026-12-01T09:00:00.000Z"}`.
Errors are JSON objects such as `{"error": "not found"}`.
