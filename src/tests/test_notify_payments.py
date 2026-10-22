from decimal import Decimal

import pytest

import api.notify as notify
from api.notify import payment_recorded_message, payment_undone_message

GROUP = {"id": 12, "name": "Bali Trip", "telegram_chat_id": -100123}
MEI = {"id": 1002, "first_name": "Mei", "last_name": None, "username": "mei"}
ASH = {"id": 1001, "first_name": "Ash", "last_name": None, "username": "ash"}
PAYMENT = {
    "id": 55,
    "from_user_id": 1002,
    "to_user_id": 1001,
    "from_user": MEI,
    "to_user": ASH,
    "amount": Decimal("30.00"),
    "currency": "SGD",
}


@pytest.fixture(autouse=True)
def bot_names(monkeypatch):
    monkeypatch.setattr(notify, "BOT_NAME", "payMeLahzDevBot")
    monkeypatch.setattr(notify, "MINIAPP_SHORT_NAME", "app")


def test_payment_recorded_when_payer_is_square():
    text, buttons = payment_recorded_message(PAYMENT, payer_settled=True)
    assert text == "<b>Mei paid Ash SGD 30.00</b>\nMei is all square now. Shiok."
    assert buttons == [("View payment", "https://t.me/payMeLahzDevBot/app?startapp=p55")]


def test_payment_recorded_partial_has_no_shiok_line():
    text, _ = payment_recorded_message(PAYMENT, payer_settled=False)
    assert text == "<b>Mei paid Ash SGD 30.00</b>"


def test_payment_undone():
    text, buttons = payment_undone_message(GROUP, ASH, PAYMENT)
    assert text == "<b>Ash undid a payment</b>\nMei → Ash SGD 30.00 is back in the balances."
    assert buttons == [("Balances", "https://t.me/payMeLahzDevBot/app?startapp=g12_bal")]


def test_payment_messages_escape_names():
    evil = {**PAYMENT, "from_user": {**MEI, "first_name": "<b>Mei</b>"}}
    text, _ = payment_recorded_message(evil, payer_settled=True)
    assert "&lt;b&gt;Mei&lt;/b&gt;" in text
    assert "<b>Mei</b>" not in text


def test_payment_message_survives_a_missing_user_row():
    text, _ = payment_recorded_message({**PAYMENT, "from_user": None}, payer_settled=False)
    assert text == "<b>User 1002 paid Ash SGD 30.00</b>"
