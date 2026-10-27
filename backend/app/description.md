# What are we building?

As a student, I want to see dining locations and what payments they accept so that I can find places to eat with my Husky Card. Returns hardcoded data matching the dining_locations table.

## Acceptance Criteria
1. GET /dining returns a list of dining locations
2. GET /dining/{diningId} returns one location, or 404 if not found
3. GET /dining supports an optional filter for accepts_dining_dollars
4. Pydantic schema matches the database diagram fields

## Priority
Medium

## Effort Estimate
M — 1-2 days

## Related issues or design docs (optional)
No response