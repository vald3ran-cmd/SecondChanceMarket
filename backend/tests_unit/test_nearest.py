"""Nearest search, seller's privacy and reputation."""
import asyncio

from test_security_payments import env, register, make_listing, make_ready, server  # noqa: F401

FABRIANO = {"latitude": 43.3365, "longitude": 12.9046}


def add(c, headers, title, lat, lng):
    make_ready(headers)
    r = c.post("/api/listings", headers=headers, json={
        "title": title, "description": "Ok", "price": 10, "category": "Altro", "condition": "Buono",
        "latitude": lat, "longitude": lng})
    assert r.status_code == 200, r.text
    return r.json()["id"]


def test_nearest_first_and_coordinates_never_public(env):
    c, _ = env
    seller, _ = register(c, "Seller", "seller@example.com")
    lid = add(c, seller, "Fabriano", 43.3370, 12.9050)
    add(c, seller, "Jesi", 43.5228, 13.2437)
    add(c, seller, "Matelica", 43.2560, 13.0090)
    add(c, seller, "Milano", 45.4642, 9.19)
    near = c.get("/api/listings", params={**FABRIANO, "radius_km": 100, "sort": "nearest"}).json()
    assert [l["title"] for l in near] == ["Fabriano", "Matelica", "Jesi"]
    assert near[0]["distance_km"] == 1 and 25 < near[2]["distance_km"] < 40
    page2 = c.get("/api/listings", params={**FABRIANO, "radius_km": 100, "sort": "nearest", "skip": 1, "limit": 1}).json()
    assert [l["title"] for l in page2] == ["Matelica"]
    everywhere = c.get("/api/listings").json()
    assert len(everywhere) == 4
    for l in near + everywhere + [c.get(f"/api/listings/{lid}").json()]:
        assert "latitude" not in l and "longitude" not in l


def test_unknown_position_is_not_rome(env):
    c, _ = env
    seller, _ = register(c, "Seller", "seller@example.com")
    make_listing(c, seller)
    assert c.get("/api/listings", params={"latitude": 41.9028, "longitude": 12.4964, "sort": "nearest"}).json() == []
    assert len(c.get("/api/listings").json()) == 1


def test_seller_reputation(env):
    c, _ = env
    seller, sid = register(c, "Seller", "seller@example.com")
    lid = make_listing(c, seller)
    assert c.get(f"/api/listings/{lid}").json()["seller_rating_count"] == 0
    asyncio.get_event_loop().run_until_complete(
        server.db.users.update_one({"id": sid}, {"$set": {"rating_avg": 4.5, "rating_count": 2}}))
    d = c.get(f"/api/listings/{lid}").json()
    assert (d["seller_rating_avg"], d["seller_rating_count"]) == (4.5, 2)
    p = c.get(f"/api/users/{sid}").json()
    assert (p["rating_avg"], p["rating_count"]) == (4.5, 2)
    assert "email" not in p and "latitude" not in p
