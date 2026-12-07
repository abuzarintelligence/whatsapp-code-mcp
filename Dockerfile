FROM node:20-alpine

WORKDIR /app

COPY package.json PLAYBOOK.md ./
COPY bin ./bin
COPY src ./src

ENV NODE_ENV=production \
    MCP_HTTP=true \
    MCP_HTTP_HOST=0.0.0.0 \
    MCP_HTTP_PORT=8765 \
    WHISPER_ENABLED=false \
    STATE_DIR=/data/state

EXPOSE 8765

VOLUME ["/workspace", "/data/state"]

CMD ["node", "bin/cli.js", "--http"]
