"""Same rule as bot/handlers/balance_handler._get_effective_simplify, minus the in-view toggle."""

from services.balance_service import BalanceService


def test_group_default_on_wins_over_user():
    assert (
        BalanceService.effective_simplify({"simplify_debts": True}, {"simplify_debts": False})
        is True
    )


def test_group_default_off_falls_back_to_user():
    assert (
        BalanceService.effective_simplify({"simplify_debts": False}, {"simplify_debts": True})
        is True
    )
    assert (
        BalanceService.effective_simplify({"simplify_debts": False}, {"simplify_debts": False})
        is False
    )
