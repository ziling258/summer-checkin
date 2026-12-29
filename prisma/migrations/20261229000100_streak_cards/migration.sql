ALTER TABLE "user"
  ADD COLUMN "claimedStreakCards" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "rewardCards" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "user_reward_cards_valid" CHECK ("rewardCards" >= 0 AND "rewardCards" <= "claimedStreakCards");
