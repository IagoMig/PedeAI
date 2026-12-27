-- 0009_audit_logs_append_only.sql
-- Hardening: audit_logs é imutável (append-only) para tenants autenticados

DROP POLICY IF EXISTS audit_logs_isolation_policy ON public.audit_logs;
DROP POLICY IF EXISTS audit_logs_select_policy ON public.audit_logs;
DROP POLICY IF EXISTS audit_logs_insert_policy ON public.audit_logs;

CREATE POLICY audit_logs_select_policy ON public.audit_logs
  FOR SELECT
  USING (
    (SELECT app_sec.is_platform_admin())
    OR (tenant_id = (SELECT app_sec.current_tenant_id()) AND app_sec.user_has_tenant_membership(tenant_id))
  );

CREATE POLICY audit_logs_insert_policy ON public.audit_logs
  FOR INSERT
  WITH CHECK (
    (SELECT app_sec.is_platform_admin())
    OR (tenant_id = (SELECT app_sec.current_tenant_id()) AND app_sec.user_has_tenant_membership(tenant_id))
  );
