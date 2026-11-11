# Canned replies until the LangChain agent exists. building_id values match backend/data/seed/buildings.csv.

import re

from app.schemas.chat import ChatResponse, Suggestion

DINING_REPLY = ChatResponse(
    reply="Here are the closest places to grab food.",
    suggestions=[
        Suggestion(
            name="Curry Student Center food court",
            building_id=2,
            detail="Takes dining dollars and Husky dollars",
        ),
        Suggestion(
            name="Equator Coffees",
            building_id=1,
            detail="Coffee and snacks in Snell Library. Husky dollars only",
        ),
    ],
)

PRINTER_REPLY = ChatResponse(
    reply="You can print at these spots.",
    suggestions=[
        Suggestion(
            name="Snell Library printers",
            building_id=1,
            detail="First floor, open 24 hours",
        ),
        Suggestion(
            name="Curry Student Center printers",
            building_id=2,
            detail="Second floor near the student organization offices",
        ),
    ],
)

BATHROOM_REPLY = ChatResponse(
    reply="Here are the nearest bathrooms.",
    suggestions=[
        Suggestion(
            name="Curry Student Center restrooms",
            building_id=2,
            detail="On every floor",
        ),
        Suggestion(
            name="Snell Library restrooms",
            building_id=1,
            detail="On every floor, open 24 hours",
        ),
        Suggestion(
            name="Richards Hall restrooms",
            building_id=3,
            detail="First floor",
        ),
    ],
)

DEFAULT_REPLY = ChatResponse(
    reply="I can help you find dining, printers, and bathrooms on campus. Try asking about one of those.",
)

# Checked in order, so the first topic with a matching keyword wins.
# A keyword matches the start of a word, so "print" catches "printer" but "eat" skips "seat".
KEYWORD_REPLIES = [
    (("dining", "food", "eat", "coffee"), DINING_REPLY),
    (("print",), PRINTER_REPLY),
    (("bathroom", "restroom", "toilet"), BATHROOM_REPLY),
]


def canned_reply(message: str) -> ChatResponse:
    words = re.findall(r"[a-z]+", message.lower())
    for keywords, reply in KEYWORD_REPLIES:
        if any(word.startswith(keyword) for word in words for keyword in keywords):
            return reply
    return DEFAULT_REPLY
