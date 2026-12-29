-- AlterTable
ALTER TABLE "users" ADD COLUMN     "resetPasswordAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "verificationAttempts" INTEGER NOT NULL DEFAULT 0;

-- Outstanding codes used the previous hash format and are short-lived, so they are invalidated.
UPDATE "users" SET "verificationToken" = NULL, "verificationTokenExpiry" = NULL,
                   "resetPasswordCode" = NULL, "resetPasswordExpiry" = NULL;
