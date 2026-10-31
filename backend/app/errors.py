"""Errors shared by the model backends."""


class ModelUnavailable(RuntimeError):
    """The model can't answer right now. `state` is machine-readable (missing, downloading, loading, no_gpu, no_vram,
    unreachable, not_installed, error); the message is safe to show to users."""

    def __init__(self, state: str, message: str):
        super().__init__(message)
        self.state = state
