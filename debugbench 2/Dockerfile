FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev coreutils && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm install --legacy-peer-deps --no-audit --no-fund
COPY . .
ENV NODE_ENV=production
ENV DATA_DIR=/var/data
EXPOSE 3000
CMD ["npm", "start"]
