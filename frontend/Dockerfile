FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# next.config.js resolves rewrites at build time, so the backend URL must be known here
ARG DOCMIND_BACKEND_URL=http://backend:8000
ENV DOCMIND_BACKEND_URL=$DOCMIND_BACKEND_URL
RUN npm run build && chown -R node:node /app/.next
USER node
CMD ["npm", "run", "start"]
