import json
import logging
import os
import time
import redis

logging.basicConfig(level=logging.INFO, format="%(message)s")
log = logging.getLogger("notifier")
client = redis.Redis.from_url(os.environ.get("REDIS_URL", "redis://redis:6379/0"), decode_responses=True)

while True:
    try:
        item = client.blpop("notifications", timeout=5)
        if item:
            event = json.loads(item[1])
            log.info("NOTIFICATION_RECEIVED poll_id=%s username=%s option=%s",
                     event.get("poll_id"), event.get("username"), event.get("option"))
    except redis.RedisError:
        log.exception("Redis connection failed")
        time.sleep(2)
