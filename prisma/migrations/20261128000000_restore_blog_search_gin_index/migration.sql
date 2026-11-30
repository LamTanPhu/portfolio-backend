-- Restores the GIN index on blogs.search_vector.
--
-- 20260905104931_blog_search_vector created it in raw SQL; the Prisma schema did not
-- declare it, so Prisma treated it as drift and 20260905105000 dropped it again.
-- Any database built by running the migrations in order therefore ended up with NO
-- index, and `search_vector @@ websearch_to_tsquery(...)` sequential-scanned the table.
--
-- The index is now declared in schema.prisma (@@index([searchVector], type: Gin, ...)),
-- so Prisma tracks it and will no longer propose to drop it.
-- IF NOT EXISTS keeps this safe on a database where the index was recreated by hand.

-- CreateIndex
CREATE INDEX IF NOT EXISTS "blog_search_vector_idx" ON "blogs" USING GIN ("search_vector");
