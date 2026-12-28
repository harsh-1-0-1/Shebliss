INDIAN_STATES = (
    "Andhra Pradesh",
    "Arunachal Pradesh",
    "Assam",
    "Bihar",
    "Chhattisgarh",
    "Goa",
    "Gujarat",
    "Haryana",
    "Himachal Pradesh",
    "Jharkhand",
    "Karnataka",
    "Kerala",
    "Madhya Pradesh",
    "Maharashtra",
    "Manipur",
    "Meghalaya",
    "Mizoram",
    "Nagaland",
    "Odisha",
    "Punjab",
    "Rajasthan",
    "Sikkim",
    "Tamil Nadu",
    "Telangana",
    "Tripura",
    "Uttar Pradesh",
    "Uttarakhand",
    "West Bengal",
    "Andaman and Nicobar Islands",
    "Chandigarh",
    "Dadra and Nagar Haveli and Daman and Diu",
    "Delhi",
    "Jammu and Kashmir",
    "Ladakh",
    "Lakshadweep",
    "Puducherry",
)

DEFAULT_BLOCKED_STATES = [
    "Jammu and Kashmir",
    "Ladakh",
    "Arunachal Pradesh",
    "Assam",
    "Sikkim",
    "Nagaland",
    "Manipur",
    "Mizoram",
    "Tripura",
    "Meghalaya",
]

_STATE_PIN_PREFIXES = {
    "Jammu and Kashmir": [("180", "193")],
    "Ladakh": [("194", "194")],
    "Sikkim": [("737", "737")],
    "Assam": [("780", "789")],
    "Arunachal Pradesh": [("790", "792")],
    "Meghalaya": [("793", "794")],
    "Manipur": [("795", "795")],
    "Mizoram": [("796", "796")],
    "Nagaland": [("797", "798")],
    "Tripura": [("799", "799")],
}

_ALIASES = {
    "chattisgarh": "Chhattisgarh",
    "orissa": "Odisha",
    "pondicherry": "Puducherry",
    "new delhi": "Delhi",
    "nct of delhi": "Delhi",
    "dadra and nagar haveli": "Dadra and Nagar Haveli and Daman and Diu",
    "daman and diu": "Dadra and Nagar Haveli and Daman and Diu",
}


def canonical_state(state: str | None) -> str | None:
    key = " ".join((state or "").replace("&", "and").lower().split())
    if not key:
        return None
    if key in _ALIASES:
        return _ALIASES[key]
    return next((s for s in INDIAN_STATES if s.lower() == key), None)


def blocked_region(state: str | None, pincode: str | None, blocked_states: list[str] | None) -> str | None:
    blocked = set(blocked_states or [])
    if not blocked:
        return None
    name = canonical_state(state)
    if name in blocked:
        return name
    prefix = (pincode or "").strip()[:3]
    if len(prefix) == 3 and prefix.isdigit():
        for region in blocked:
            for low, high in _STATE_PIN_PREFIXES.get(region, []):
                if low <= prefix <= high:
                    return region
    return None


def not_available_message(region: str) -> str:
    return f"Sorry, we don't deliver to {region} yet."
