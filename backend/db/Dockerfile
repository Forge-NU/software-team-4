# The PostGIS image plus pgvector, so one database handles both maps and AI search.
FROM postgis/postgis:16-3.4

# This image is built on Debian 11, whose PostgreSQL packages have moved to the archive server.
RUN sed -i 's|apt.postgresql.org|apt-archive.postgresql.org|' /etc/apt/sources.list.d/pgdg.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends postgresql-16-pgvector \
    && rm -rf /var/lib/apt/lists/*
