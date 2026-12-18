from flask import Flask, jsonify, request
import logging

app = Flask(__name__)
logging.basicConfig(level=logging.INFO, format="%(message)s")
log = logging.getLogger("reports")

@app.post("/reports/votes")
def receive_vote():
    data = request.get_json(silent=True) or {}
    log.info("REPORT_RECEIVED poll_id=%s option=%s username=%s",
             data.get("poll_id"), data.get("option"), data.get("username"))
    return jsonify({"status": "received"}), 202

@app.get("/health")
def health():
    return jsonify({"status": "ok"})

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5001)
