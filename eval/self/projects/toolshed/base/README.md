# toolshed

A small JSON API for the tool shed we share in the neighbourhood: which tools there are and who has them.

```
PORT=3000 DATA_FILE=toolshed.json node server.js
```

| Request | Body | Answer |
| --- | --- | --- |
| `GET /tools` | | all tools |
| `POST /tools` | `{"name": "Ladder"}` | 201 and the new tool |
| `GET /tools/:id` | | one tool |
| `POST /tools/:id/checkout` | `{"member": "Ioana"}` | the tool, now on loan |
| `POST /tools/:id/return` | | the tool, back in the shed |

A tool looks like `{"id": 1, "name": "Ladder", "loan": {"member": "Ioana"}}`, with `"loan": null` when it is in the shed. Errors look like `{"error": "tool not found"}`.

Everything is kept in the file named by `DATA_FILE`; `data/example.json` shows what one looks like. Run the tests with `npm test`.
