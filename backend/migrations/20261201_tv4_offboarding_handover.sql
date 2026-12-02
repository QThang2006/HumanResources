-- SCRUM-31: run once before starting the updated backend when synchronize is disabled.
-- Existing delivery timestamps do not prove that handover has been completed.
ALTER TABLE offboarding_cases
  ADD COLUMN it_handover_confirmed_at DATETIME NULL,
  ADD COLUMN finance_settled_at DATETIME NULL,
  ADD COLUMN work_handover_confirmed_at DATETIME NULL;
