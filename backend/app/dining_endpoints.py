import pydantic as pyd

def get_dining_endpoints() -> list[pyd.BaseModel]:
    """
    Returns a list of dining endpoints.

    Returns:
        list[pyd.BaseModel]: A list of dining endpoints.
    """
    return [
        pyd.BaseModel(
            name="Get Dining Options",
            path="/dining/options",
            method="GET",
            description="Retrieve a list of available dining options."
        ),
        pyd.BaseModel(
            name="Get Dining Menu",
            path="/dining/menu/{restaurant_id}",
            method="GET",
            description="Retrieve the menu for a specific restaurant."
        ),
        pyd.BaseModel(
            name="Place Dining Order",
            path="/dining/order",
            method="POST",
            description="Place an order for dining."
        ),
        pyd.BaseModel(
            name="Get Order Status",
            path="/dining/order/{order_id}/status",
            method="GET",
            description="Check the status of a specific dining order."
        ),
    ]

print(get_dining_endpoints())