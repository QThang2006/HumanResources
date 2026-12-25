-- SCRUM-30: apply once before starting the updated backend if synchronize is off.
-- Existing documents retain their prior company-wide access.
ALTER TABLE documents
  ADD COLUMN visibility ENUM('ALL_EMPLOYEES','MANAGERS_ONLY','HR_ADMIN_ONLY') NOT NULL DEFAULT 'ALL_EMPLOYEES',
  ADD COLUMN processing_error VARCHAR(500) NULL,
  ADD COLUMN extraction_method VARCHAR(10) NULL;
