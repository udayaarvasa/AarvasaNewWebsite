-- A buyer/counterpart/property can have exactly one conversation. The empty
-- string represents the application-level null propertySlug so concurrent
-- retries cannot create duplicate desk/developer threads.
CREATE UNIQUE INDEX "ChatConversation_identity_key"
ON "ChatConversation" ("buyerId", "developerId", COALESCE("propertySlug", ''));
