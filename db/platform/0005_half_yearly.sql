-- A 6-month ("Half-yearly") plan period, next to monthly, quarterly and yearly.
-- The old checks only allowed 1, 3 or 12 months: drop every check on these two columns and add them again.
do $$
declare c record;
begin
  for c in select conname from pg_constraint
    where conrelid = 'platform_plans'::regclass and contype = 'c'
      and (pg_get_constraintdef(oid) like '%billing_period%' or pg_get_constraintdef(oid) like '%period_months%')
  loop
    execute format('alter table platform_plans drop constraint %I', c.conname);
  end loop;
end $$;

alter table platform_plans add constraint platform_plans_period_check check (
  (billing_period = 'monthly' and period_months = 1) or (billing_period = 'quarterly' and period_months = 3)
  or (billing_period = 'half_yearly' and period_months = 6) or (billing_period = 'yearly' and period_months = 12));
