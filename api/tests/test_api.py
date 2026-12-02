from conftest import balance

WELCOME = 100_000


def bet(client, headers, selections, stake=1000):
    return client.post("/bets", headers=headers, json={"stake_cents": stake, "selections": selections})


def sel(event_id, pick="home", odds=185):
    return {"event_id": event_id, "pick": pick, "odds": odds}


# ---------- auth ----------


def test_register_gives_welcome_credits(client, player):
    me = client.get("/me", headers=player).json()
    assert me["balance_cents"] == WELCOME
    ledger = client.get("/wallet/transactions", headers=player).json()
    assert [t["kind"] for t in ledger["items"]] == ["welcome"]


def test_duplicate_email_and_bad_login(client, player):
    res = client.post("/auth/register", json={"email": "SAM@example.com", "name": "Sam", "password": "password123"})
    assert res.status_code == 409 and res.json()["code"] == "email_taken"
    res = client.post("/auth/login", json={"email": "sam@example.com", "password": "wrong-password"})
    assert res.status_code == 401 and res.json()["error"] == "Wrong email or password"


def test_requests_without_token_are_rejected(client):
    assert client.get("/me").status_code == 401
    assert client.get("/me", headers={"Authorization": "Bearer not-a-token"}).status_code == 401


def test_validation_errors_use_one_shape(client):
    res = client.post("/auth/register", json={"email": "nope", "name": "S", "password": "short"})
    assert res.status_code == 422
    body = res.json()
    assert body["code"] == "validation_error"
    assert {d["field"] for d in body["details"]} == {"email", "name", "password"}


# ---------- events ----------


def test_events_split_into_upcoming_live_and_results(client, admin, make_event, clock):
    soon, later = make_event(hours=1), make_event(sport="tennis", hours=5)
    assert [e["id"] for e in client.get("/events").json()] == [soon, later]
    assert [e["id"] for e in client.get("/events?sport=tennis").json()] == [later]

    clock.advance(hours=2)
    live = client.get("/events?when=live").json()
    assert [e["id"] for e in live] == [soon] and live[0]["status"] == "live" and not live[0]["bettable"]

    client.post(f"/admin/events/{soon}/settle", headers=admin, json={"home_score": 2, "away_score": 1})
    result = client.get("/events?when=results").json()[0]
    assert result["result"] == "home" and result["score"] == {"home": 2, "away": 1}
    assert client.get("/sports").json() == [{"sport": "tennis", "upcoming": 1}]


# ---------- placing bets ----------


def test_single_bet_takes_stake_and_records_it(client, player, make_event):
    eid = make_event()
    res = bet(client, player, [sel(eid)], stake=1000)
    assert res.status_code == 201
    body = res.json()
    assert body["type"] == "single" and body["total_odds"] == 185 and body["potential_return_cents"] == 1850
    assert balance(client, player) == WELCOME - 1000
    ledger = client.get("/wallet/transactions", headers=player).json()["items"]
    assert ledger[0] == {**ledger[0], "kind": "stake", "amount_cents": -1000, "bet_id": body["id"]}


def test_accumulator_multiplies_odds(client, player, make_event):
    a, b = make_event(), make_event(sport="basketball", home=210, away=170)
    body = bet(client, player, [sel(a), sel(b, "home", 210)], stake=1000).json()
    assert body["type"] == "accumulator"
    assert body["total_odds"] == 389  # 1.85 x 2.10 = 3.885, rounded half up
    assert body["potential_return_cents"] == 3890


def test_changed_odds_are_reported_not_accepted(client, player, make_event):
    eid = make_event()
    res = bet(client, player, [sel(eid, odds=200)])
    assert res.status_code == 409
    assert res.json()["code"] == "odds_changed"
    assert res.json()["details"] == [{"event_id": eid, "pick": "home", "odds": 185}]
    assert balance(client, player) == WELCOME


def test_cannot_bet_after_kick_off(client, player, make_event, clock):
    eid = make_event(hours=1)
    clock.advance(hours=1)
    res = bet(client, player, [sel(eid)])
    assert res.status_code == 409 and res.json()["code"] == "event_closed"


def test_bet_slip_rules(client, player, make_event):
    eid, tennis = make_event(), make_event(sport="tennis")
    assert bet(client, player, [sel(eid), sel(eid, "away", 420)]).json()["code"] == "duplicate_event"
    assert bet(client, player, [sel(tennis, "draw", 300)]).json()["code"] == "invalid_pick"
    assert bet(client, player, [sel(999)]).status_code == 404
    assert bet(client, player, [sel(eid)], stake=50).status_code == 422  # under the 1.00 minimum
    assert bet(client, player, [sel(eid)], stake=60_000).status_code == 422  # over the 500.00 maximum


def test_cannot_stake_more_than_balance(client, player, make_event):
    eid = make_event()
    for _ in range(2):
        assert bet(client, player, [sel(eid)], stake=50_000).status_code == 201
    res = bet(client, player, [sel(eid)], stake=100)
    assert res.status_code == 400 and res.json()["code"] == "insufficient_balance"
    assert balance(client, player) == 0


def test_players_only_see_their_own_bets(client, player, make_event):
    eid = make_event()
    bet_id = bet(client, player, [sel(eid)]).json()["id"]
    other = client.post("/auth/register", json={"email": "kim@example.com", "name": "Kim", "password": "password123"})
    headers = {"Authorization": f"Bearer {other.json()['token']}"}
    assert client.get(f"/bets/{bet_id}", headers=headers).status_code == 404
    assert client.get("/bets", headers=headers).json()["total"] == 0
    assert client.get(f"/bets/{bet_id}", headers=player).status_code == 200


# ---------- settling ----------


def test_winning_single_pays_out(client, player, admin, make_event, clock):
    eid = make_event()
    bet_id = bet(client, player, [sel(eid)], stake=1000).json()["id"]
    clock.advance(hours=3)
    res = client.post(f"/admin/events/{eid}/settle", headers=admin, json={"home_score": 2, "away_score": 0})
    assert res.json()["bets_settled"] == 1
    settled = client.get(f"/bets/{bet_id}", headers=player).json()
    assert settled["status"] == "won" and settled["payout_cents"] == 1850
    assert balance(client, player) == WELCOME - 1000 + 1850


def test_accumulator_waits_for_every_match_and_loses_on_one_miss(client, player, admin, make_event, clock):
    a, b = make_event(hours=1), make_event(hours=4)
    bet_id = bet(client, player, [sel(a), sel(b)], stake=1000).json()["id"]
    clock.advance(hours=2)
    client.post(f"/admin/events/{a}/settle", headers=admin, json={"home_score": 1, "away_score": 0})
    assert client.get(f"/bets/{bet_id}", headers=player).json()["status"] == "open"
    clock.advance(hours=3)
    client.post(f"/admin/events/{b}/settle", headers=admin, json={"home_score": 1, "away_score": 1})
    final = client.get(f"/bets/{bet_id}", headers=player).json()
    assert final["status"] == "lost" and [s["status"] for s in final["selections"]] == ["won", "lost"]
    assert balance(client, player) == WELCOME - 1000


def test_cancelled_match_voids_its_leg(client, player, admin, make_event, clock):
    a, b = make_event(hours=1), make_event(hours=1)
    single = bet(client, player, [sel(b)], stake=500).json()["id"]
    acca = bet(client, player, [sel(a), sel(b)], stake=1000).json()["id"]
    client.post(f"/admin/events/{b}/cancel", headers=admin)
    assert client.get(f"/bets/{single}", headers=player).json()["status"] == "void"
    clock.advance(hours=2)
    client.post(f"/admin/events/{a}/settle", headers=admin, json={"home_score": 3, "away_score": 1})
    acca_bet = client.get(f"/bets/{acca}", headers=player).json()
    assert acca_bet["status"] == "won" and acca_bet["payout_cents"] == 1850  # paid at the remaining leg's odds
    kinds = [t["kind"] for t in client.get("/wallet/transactions", headers=player).json()["items"]]
    assert kinds[:2] == ["payout", "refund"]
    assert balance(client, player) == WELCOME - 500 - 1000 + 500 + 1850


def test_settling_rules(client, admin, make_event, clock):
    future, tennis = make_event(hours=1), make_event(sport="tennis", hours=1)
    assert (
        client.post(f"/admin/events/{future}/settle", headers=admin, json={"home_score": 1, "away_score": 0}).json()[
            "code"
        ]
        == "not_started"
    )
    clock.advance(hours=2)
    assert (
        client.post(f"/admin/events/{tennis}/settle", headers=admin, json={"home_score": 1, "away_score": 1}).json()[
            "code"
        ]
        == "invalid_result"
    )
    client.post(f"/admin/events/{future}/settle", headers=admin, json={"home_score": 1, "away_score": 0})
    again = client.post(f"/admin/events/{future}/settle", headers=admin, json={"home_score": 0, "away_score": 1})
    assert again.status_code == 409 and again.json()["code"] == "already_settled"


# ---------- admin ----------


def test_players_cannot_use_admin_routes(client, player, make_event):
    eid = make_event()
    res = client.post(f"/admin/events/{eid}/cancel", headers=player)
    assert res.status_code == 403 and res.json()["code"] == "forbidden"


def test_admin_creates_events_and_changes_odds(client, admin, player, clock):
    payload = {
        "sport": "basketball",
        "league": "Test",
        "home": "Bay Hawks",
        "away": "Metro Kings",
        "starts_at": "2026-12-01T15:00:00Z",
        "odds": {"home": 150, "draw": None, "away": 250},
    }
    created = client.post("/admin/events", headers=admin, json=payload)
    assert created.status_code == 201 and created.json()["bettable"]
    eid = created.json()["id"]
    bad = client.post("/admin/events", headers=admin, json={**payload, "odds": {"home": 150, "draw": 300, "away": 250}})
    assert bad.json()["code"] == "invalid_odds"
    past = client.post("/admin/events", headers=admin, json={**payload, "starts_at": "2026-12-01T11:00:00Z"})
    assert past.json()["code"] == "invalid_start"

    bet_id = bet(client, player, [sel(eid, odds=150)]).json()["id"]
    client.patch(f"/admin/events/{eid}/odds", headers=admin, json={"odds": {"home": 130, "draw": None, "away": 320}})
    assert client.get(f"/events/{eid}").json()["odds"]["home"] == 130
    assert client.get(f"/bets/{bet_id}", headers=player).json()["selections"][0]["odds"] == 150  # placed odds are kept


# ---------- wallet and leaderboard ----------


def test_top_up_only_when_low_and_once_a_day(client, player, make_event, clock):
    assert client.post("/wallet/top-up", headers=player).json()["code"] == "top_up_not_needed"
    eid = make_event()
    bet(client, player, [sel(eid)], stake=50_000)
    bet(client, player, [sel(eid)], stake=49_500)
    assert balance(client, player) == 500
    assert client.post("/wallet/top-up", headers=player).json()["balance_cents"] == 10_500
    bet(client, player, [sel(eid)], stake=10_000)
    res = client.post("/wallet/top-up", headers=player)
    assert res.status_code == 429 and res.json()["details"]["retry_at"] == "2026-12-02T12:00:00Z"
    clock.advance(hours=24)
    assert client.post("/wallet/top-up", headers=player).status_code == 200


def test_leaderboard_ranks_by_profit(client, player, admin, make_event, clock):
    eid = make_event()
    bet(client, player, [sel(eid)], stake=2000)
    clock.advance(hours=3)
    client.post(f"/admin/events/{eid}/settle", headers=admin, json={"home_score": 1, "away_score": 0})
    assert client.get("/leaderboard").json() == [
        {"rank": 1, "name": "Sam", "settled_bets": 1, "won_bets": 1, "profit_cents": 1700}
    ]


def test_bets_list_filters_and_pages(client, player, make_event):
    eid = make_event()
    for _ in range(3):
        bet(client, player, [sel(eid)], stake=100)
    page = client.get("/bets?status=open&page_size=2", headers=player).json()
    assert page["total"] == 3 and page["total_pages"] == 2 and len(page["items"]) == 2
    assert client.get("/bets?status=settled", headers=player).json()["total"] == 0


def test_demo_seed_is_consistent(clock):
    """Every seeded balance must match the sum of that player's ledger."""
    from fastapi.testclient import TestClient
    from sqlalchemy import func, select

    from app.main import Settings, create_app
    from app.models import Transaction, User

    app = create_app(Settings(database_url="sqlite://", seed=True), clock=clock)
    with app.state.sessions() as db:
        for user in db.scalars(select(User)):
            total = db.scalar(select(func.sum(Transaction.amount_cents)).where(Transaction.user_id == user.id))
            assert user.balance_cents == total
    client = TestClient(app)
    login = client.post("/auth/login", json={"email": "fan@matchday.dev", "password": "demo1234"})
    assert login.status_code == 200
    assert len(client.get("/events?when=live").json()) == 2
