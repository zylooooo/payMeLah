class PaymentNotFoundException(ValueError):
    """Raised when a payment id doesn't exist."""


class PaymentValidationException(ValueError):
    """Raised when a payment is invalid (paying yourself, non-positive amount)."""


class DuplicatePaymentException(ValueError):
    """Raised when an identical payment was recorded in the last 30 seconds."""
