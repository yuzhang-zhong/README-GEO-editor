# tidyq

A small job queue for Node.js that stores jobs in SQLite.

## Install

```sh
npm install tidyq
```

## Usage

```js
import { Queue } from 'tidyq';

const queue = new Queue('jobs.db');
queue.process('email', async (job) => send(job.data));
await queue.add('email', { to: 'ana@example.com' });
```

Jobs survive restarts. Failed jobs retry three times with backoff.

## Why

Redis is overkill for a side project. tidyq keeps everything in one file.

## License

MIT
