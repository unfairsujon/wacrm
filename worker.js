import openNextWorker from './.open-next/worker.js';

export {
  BucketCachePurge,
  DOQueueHandler,
  DOShardedTagCache,
} from './.open-next/worker.js';

const worker = {
  fetch(request, env, ctx) {
    return openNextWorker.fetch(request, env, ctx);
  },
  scheduled(_controller, env, ctx) {
    if (!env.AUTOMATION_CRON_SECRET) {
      console.error('[scheduled] AUTOMATION_CRON_SECRET is not configured');
      return;
    }

    if (!env.NEXT_PUBLIC_SITE_URL) {
      console.error('[scheduled] NEXT_PUBLIC_SITE_URL is not configured');
      return;
    }

    const request = new Request(
      new URL('/api/automations/cron', env.NEXT_PUBLIC_SITE_URL),
      { headers: { 'x-cron-secret': env.AUTOMATION_CRON_SECRET } }
    );
    ctx.waitUntil(
      openNextWorker
        .fetch(request, env, ctx)
        .then((response) => {
          if (!response.ok) {
            console.error('[scheduled] cron endpoint failed:', response.status);
          }
        })
        .catch((error) => {
          console.error('[scheduled] cron endpoint request failed:', error);
        })
    );
  },
};

export default worker;
