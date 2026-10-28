FROM python:3.12-slim
WORKDIR /app

COPY requirements.txt ./
# RapidOCR declares full opencv-python (needs libGL); install it without deps and use the headless build
RUN pip install --no-cache-dir -r requirements.txt faiss-cpu \
        opencv-python-headless onnxruntime pyclipper Shapely PyYAML six tqdm \
    && pip install --no-cache-dir --no-deps rapidocr-onnxruntime

# Neural embeddings are large (PyTorch). Opt in with: docker compose build --build-arg WITH_EMBEDDINGS=1
ARG WITH_EMBEDDINGS=0
RUN if [ "$WITH_EMBEDDINGS" = "1" ]; then \
      pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu \
      && pip install --no-cache-dir sentence-transformers; \
    fi

COPY app ./app
ENV DOCMIND_DATA=/app/data HF_HOME=/app/data/.hf
RUN useradd --create-home --uid 1000 docmind \
    && mkdir -p /app/data && chown -R docmind:docmind /app/data
USER docmind

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
    CMD python -c "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/api/health', timeout=4)"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
