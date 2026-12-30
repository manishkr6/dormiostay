"""Enforce mandatory PostgreSQL integration test identities and zero skips in CI."""

import argparse
import os
import sys
import xml.etree.ElementTree as ET
from collections.abc import Mapping
from pathlib import Path

_API_ROOT = str(Path(__file__).resolve().parents[1])
if _API_ROOT not in sys.path:
    sys.path.insert(0, _API_ROOT)

from sqlalchemy.exc import ArgumentError  # noqa: E402

from app.core.rate_limit import validate_disposable_redis_url  # noqa: E402
from app.db.test_target import validate_test_url  # noqa: E402

EXPECTED_T06_POSTGRES_MODULE = "tests.integration.test_t06_auth_postgres"
EXPECTED_T07_POSTGRES_MODULE = "tests.integration.test_t07_csrf_postgres"
EXPECTED_T08_POSTGRES_MODULE = "tests.integration.test_t08_rate_limit_postgres"
EXPECTED_T09_POSTGRES_MODULE = "tests.integration.test_t09_email_outbox_postgres"
EXPECTED_T10_POSTGRES_MODULE = "tests.integration.test_t10_email_verification_postgres"
EXPECTED_T11_POSTGRES_MODULE = "tests.integration.test_t11_password_reset_postgres"
EXPECTED_T12_POSTGRES_MODULE = "tests.security.test_postgres_rls_integration"
EXPECTED_T13_POSTGRES_MODULE = "tests.security.test_t13_admin_mfa_postgres"
EXPECTED_T14P_POSTGRES_MODULE = "tests.integration.test_t14p_profile_postgres"
EXPECTED_T15_POSTGRES_MODULE = "tests.integration.test_t15_master_data_postgres"
EXPECTED_T16_POSTGRES_MODULE = "tests.integration.test_t16_host_applications_postgres"
EXPECTED_T17_POSTGRES_MODULE = "tests.integration.test_t17_admin_hosts_postgres"
EXPECTED_T18_POSTGRES_MODULE = "tests.integration.test_t18_properties_postgres"
EXPECTED_T20_POSTGRES_MODULE = "tests.integration.test_t20_property_images_postgres"
EXPECTED_T22_POSTGRES_MODULE = "tests.integration.test_t22_property_moderation_postgres"
EXPECTED_T23_POSTGRES_MODULE = "tests.integration.test_t23_owner_availability_postgres"
EXPECTED_T24_POSTGRES_MODULE = "tests.integration.test_t24_property_search_postgres"
EXPECTED_T27_POSTGRES_MODULE = "tests.integration.test_t27_property_details_postgres"
EXPECTED_T28_POSTGRES_MODULE = "tests.integration.test_t28_saved_properties_postgres"
EXPECTED_T29_POSTGRES_MODULE = "tests.integration.test_t29_visits_postgres"
EXPECTED_T31_POSTGRES_MODULE = "tests.integration.test_t31_notifications_postgres"
EXPECTED_T32_POSTGRES_MODULE = "tests.integration.test_t32_reports_postgres"
EXPECTED_T33_POSTGRES_MODULE = "tests.integration.test_t33_admin_overview_postgres"
EXPECTED_T44_POSTGRES_MODULE = "tests.integration.test_t44_policy_acceptances_postgres"
EXPECTED_VIEWS_POSTGRES_MODULE = "tests.integration.test_listing_daily_views_postgres"
EXPECTED_T45_POSTGRES_MODULE = "tests.integration.test_t45_security_postgres"
EXPECTED_DB07_POSTGRES_MODULE = "tests.integration.test_db07_incremental_migration_postgres"

EXPECTED_T06_POSTGRES_TESTS: tuple[str, ...] = (
    "test_pg_01_04_concurrent_signup_and_23505_diagnostics[asyncio]",
    "test_pg_05_08_fk_23503_rollback_and_unrelated_constraint[asyncio]",
    "test_pg_09_10_types_digest_and_pinned_connection[asyncio]",
    "test_pg_11_real_commit_failure_at_http_boundary[asyncio]",
    "test_pg_12_13_durable_failures_and_expiry_boundaries[asyncio]",
    "test_pg_14_16_18_rotation_concurrency_and_non_revival[asyncio]",
    "test_pg_17_pooled_connection_identity_no_leak_before_reinit[asyncio]",
)

EXPECTED_T07_POSTGRES_TESTS: tuple[str, ...] = (
    "test_pg_t07_rejected_csrf_preserves_activity_and_expired_revokes[asyncio]",
)

EXPECTED_T08_POSTGRES_TESTS: tuple[str, ...] = (
    "test_pg_t08_rate_limited_requests_preserve_session_activity_and_writes[asyncio]",
)

EXPECTED_T09_POSTGRES_TESTS: tuple[str, ...] = (
    "test_pg_t09_01_schema_and_least_privilege_grants[asyncio]",
    "test_pg_t09_02_transactional_enqueue_and_rollback[asyncio]",
    "test_pg_t09_03_concurrent_skip_locked_dispatch_and_webhook_update[asyncio]",
)

EXPECTED_T10_POSTGRES_TESTS: tuple[str, ...] = (
    "test_pg_t10_01_schema_and_least_privilege_grants[asyncio]",
    "test_pg_t10_02_signup_token_persistence_verify_and_concurrent_race[asyncio]",
    "test_pg_t10_03_resend_supersession_and_verified_guard[asyncio]",
)

EXPECTED_T11_POSTGRES_TESTS: tuple[str, ...] = (
    "test_pg_t11_01_schema_and_least_privilege_grants[asyncio]",
    "test_pg_t11_02_forgot_reset_atomic_revocation_and_rollback[asyncio]",
    "test_pg_t11_03_concurrent_reset_race_and_login_serialization[asyncio]",
)

EXPECTED_T12_POSTGRES_TESTS: tuple[str, ...] = (
    "test_pg_t12_01_rls_catalog_role_and_migration_reversibility[asyncio]",
    "test_pg_t12_02_cross_user_isolation_missing_malformed_and_trigger[asyncio]",
    "test_pg_t12_03_pooled_connection_isolation_and_auth_bootstrap[asyncio]",
    "test_pg_t12_04_migrated_reset_and_rotation[asyncio]",
)

EXPECTED_T13_POSTGRES_TESTS: tuple[str, ...] = (
    "test_pg_t13_01_schema_rls_grants_and_migration_reversibility[asyncio]",
    "test_pg_t13_02_admin_mfa_lifecycle_replay_and_rls_context[asyncio]",
    "test_pg_t13_03_concurrent_mfa_verification_and_rollback[asyncio]",
)

EXPECTED_T14P_POSTGRES_TESTS: tuple[str, ...] = (
    "test_t14p_profile_roundtrip_and_rls_isolation[asyncio]",
)

EXPECTED_T15_POSTGRES_TESTS: tuple[str, ...] = (
    "test_t15_master_data_crud_rls_audit_and_seed[asyncio]",
)

EXPECTED_T16_POSTGRES_TESTS: tuple[str, ...] = (
    "test_t16_host_application_rls_concurrency_and_audit[asyncio]",
)

EXPECTED_T17_POSTGRES_TESTS: tuple[str, ...] = (
    "test_t17_admin_review_rls_concurrency_and_lifecycle[asyncio]",
)

EXPECTED_T18_POSTGRES_TESTS: tuple[str, ...] = (
    "test_t18_property_lifecycle_rls_privacy_and_suspension[asyncio]",
)

EXPECTED_T20_POSTGRES_TESTS: tuple[str, ...] = (
    "test_t20_property_images_rls_concurrency_and_lifecycle[asyncio]",
)

EXPECTED_T22_POSTGRES_TESTS: tuple[str, ...] = (
    "test_t22_property_moderation_rls_concurrency_and_public_visibility[asyncio]",
    "test_t22_installed_moderation_triggers[asyncio]",
    "test_t22_submission_requires_bound_owner_and_commits_once[asyncio]",
)

EXPECTED_T24_POSTGRES_TESTS: tuple[str, ...] = (
    "test_t24_01_search_filters_sorting_privacy_and_rls[asyncio]",
    "test_t24_02_thousand_listing_search_performance[asyncio]",
    "test_t24_03_public_listing_owner_set_security_and_equivalence[asyncio]",
    "test_t24_04_viewport_bbox_privacy_filters_and_pagination[asyncio]",
)

EXPECTED_T27_POSTGRES_TESTS: tuple[str, ...] = (
    "test_t27_01_public_detail_projection_privacy_and_distance[asyncio]",
    "test_t27_02_owner_admin_preview_authorization_and_cache_isolation[asyncio]",
    "test_t27_03_view_counter_dedup_concurrency_failures_and_isolation[asyncio]",
    "test_t27_04_first_contact_identity_and_commit_outcome[asyncio]",
    "test_t27_05_native_visitor_transport_dedup_and_isolation[asyncio]",
    "test_t27_06_native_failures_expiry_and_commit_outcome[asyncio]",
)

EXPECTED_T28_POSTGRES_TESTS: tuple[str, ...] = (
    "test_t28_01_schema_rls_catalog_and_least_privilege_grants[asyncio]",
    "test_t28_02_direct_rls_cross_account_context_and_status_isolation[asyncio]",
    "test_t28_03_save_list_remove_idempotency_unavailable_and_detail_parity[asyncio]",
    "test_t28_04_roles_status_csrf_bearer_mixed_credentials_and_cache[asyncio]",
    "test_t28_05_concurrent_duplicates_and_limit_enforcement[asyncio]",
    "test_t28_06_read_snapshot_consistency_ordering_and_totals[asyncio]",
    "test_t28_07_concurrent_saves_starting_at_exactly_199[asyncio]",
    "test_t28_08_overlapping_delete_and_save_at_the_limit[asyncio]",
    "test_t28_09_tenant_progress_is_independent_of_another_tenants_lock[asyncio]",
)

EXPECTED_T23_POSTGRES_TESTS: tuple[str, ...] = (
    "test_t23_01_trigger_rls_and_direct_sql_bypass_blocked[asyncio]",
    "test_t23_02_dashboard_counts_pagination_and_cross_owner_isolation[asyncio]",
    "test_t23_03_availability_statuses_validation_and_unchanged_confirm[asyncio]",
    "test_t23_04_concurrent_availability_updates_and_stale_token[asyncio]",
    "test_t23_05_moderation_and_owner_suspension_races[asyncio]",
    "test_t23_06_public_search_and_detail_projections_updated[asyncio]",
    "test_t23_07_bound_metadata_correlation_replay_and_context[asyncio]",
    "test_t23_08_bound_operation_locks_and_live_eligibility[asyncio]",
    "test_t23_09_unchanged_confirmation_advances_token_and_audits_once[asyncio]",
    "test_t23_10_failure_injection_rolls_back_every_change[asyncio]",
    "test_t23_11_endpoint_authorization_denials_leave_no_side_effects[asyncio]",
    "test_t23_12_wizard_edit_path_and_unrelated_audits_are_unaffected[asyncio]",
    "test_t23_13_wizard_edit_waiting_on_availability_keeps_versions_monotonic[asyncio]",
)

EXPECTED_T29_POSTGRES_TESTS: tuple[str, ...] = (
    "test_t29_01_schema_rls_triggers_and_least_privilege_grants[asyncio]",
    "test_t29_02_direct_rls_cross_account_and_ineligible_isolation[asyncio]",
    "test_t29_03_lifecycle_reschedule_completion_and_contact_privacy[asyncio]",
    "test_t29_04_roles_verification_csrf_bearer_and_room_validation[asyncio]",
    "test_t29_05_concurrent_duplicate_creation_and_terminal_recreation[asyncio]",
    "test_t29_06_concurrent_transitions_serialization_and_conflicts[asyncio]",
    "test_t29_07_atomic_rollback_on_event_failure_and_no_show_timing[asyncio]",
    "test_t29_08_suspended_listing_keeps_visits_consistent_and_cancellable[asyncio]",
    "test_t29_09_suspended_owner_listing_allows_every_tenant_transition_atomically[asyncio]",
    "test_t29_10_owner_phone_requires_both_a_revealing_status_and_a_visible_listing[asyncio]",
)

EXPECTED_T31_POSTGRES_TESTS: tuple[str, ...] = (
    "test_t31_01_schema_rls_grants_and_immutability[asyncio]",
    "test_t31_02_same_tx_writes_left_join_dedupe_and_pr55[asyncio]",
    "test_t31_03_admin_email_status_and_role_boundaries[asyncio]",
    "test_t31_04_admin_email_delivery_summary[asyncio]",
)

EXPECTED_T32_POSTGRES_TESTS: tuple[str, ...] = (
    "test_t32_01_schema_grants_and_append_only_history[asyncio]",
    "test_t32_02_direct_rls_isolation_and_target_validation[asyncio]",
    "test_t32_03_reporting_rules_and_reporter_privacy[asyncio]",
    "test_t32_04_concurrent_duplicates_create_one_open_report[asyncio]",
    "test_t32_05_competing_admin_decisions_and_transitions[asyncio]",
    "test_t32_06_any_failed_step_rolls_back_the_whole_decision[asyncio]",
    "test_t32_07_sanctions_end_every_session_and_keep_notes_apart[asyncio]",
    "test_t32_08_hidden_listing_restores_to_changes_requested[asyncio]",
    "test_t32_09_failed_sanction_email_keeps_the_decision_and_identity[asyncio]",
    "test_t32_10_refused_and_duplicate_reports_use_no_quota[asyncio]",
    "test_t32_11_audited_routes_persist_the_client_ip[asyncio]",
)

EXPECTED_T33_POSTGRES_TESTS: tuple[str, ...] = (
    "test_t33_01_routes_need_a_web_admin_with_mfa_and_are_read_only[asyncio]",
    "test_t33_02_counts_are_exact_and_match_their_queues[asyncio]",
    "test_t33_03_visits_use_the_monday_to_sunday_week_in_ist[asyncio]",
    "test_t33_04_live_listings_follow_public_visibility[asyncio]",
    "test_t33_05_audit_filters_and_pages[asyncio]",
    "test_t33_06_audit_entries_are_redacted[asyncio]",
    "test_t33_07_audit_log_cannot_be_changed[asyncio]",
    "test_t33_08_overview_is_under_two_seconds_with_50000_audit_rows[asyncio]",
)

EXPECTED_T44_POSTGRES_TESTS: tuple[str, ...] = (
    "test_t44_01_schema_policies_and_exact_grants[asyncio]",
    "test_t44_02_web_and_native_signup_store_both_acceptances[asyncio]",
    "test_t44_03_missing_malformed_and_outdated_versions_write_nothing[asyncio]",
    "test_t44_04_a_failed_acceptance_write_rolls_back_the_whole_signup[asyncio]",
    "test_t44_05_runtime_role_can_only_insert_the_three_columns[asyncio]",
    "test_t44_06_rows_are_append_only_even_for_the_table_owner[asyncio]",
    "test_t44_07_constraints_reject_duplicates_and_bad_values[asyncio]",
    "test_t44_08_newest_audit_entries_use_the_new_index[asyncio]",
)
EXPECTED_VIEWS_POSTGRES_TESTS: tuple[str, ...] = (
    "test_views_01_schema_and_exact_grants[asyncio]",
    "test_views_02_counting_writes_total_and_day_together[asyncio]",
    "test_views_03_a_failed_daily_write_rolls_back_the_total[asyncio]",
    "test_views_04_only_the_owner_reads_and_nobody_but_system_writes[asyncio]",
    "test_views_05_analytics_buckets_previous_period_and_isolation[asyncio]",
    "test_views_06_analytics_route_authorization_and_cover_photo[asyncio]",
)
EXPECTED_T45_POSTGRES_TESTS: tuple[str, ...] = (
    "test_t45_01_all_30_tables_force_rls_and_refuse_removal[asyncio]",
    "test_t45_02_rls_hides_every_private_row_from_other_accounts[asyncio]",
    "test_t45_03_dead_sessions_and_disabled_accounts_reach_no_route[asyncio]",
    "test_t45_04_credentials_that_are_mixed_forged_or_unprotected_are_refused[asyncio]",
    "test_t45_05_wrong_roles_cannot_decide_and_owners_stay_apart[asyncio]",
    "test_t45_06_hostile_search_slug_and_address_input_is_only_data[asyncio]",
    "test_t45_07_uploads_are_checked_before_and_after_the_transfer[asyncio]",
    "test_t45_08_journey_student_searches_saves_and_visits[asyncio]",
    "test_t45_09_journey_owner_applies_lists_and_goes_live[asyncio]",
    "test_t45_10_journey_report_is_handled_and_sanctions_apply_at_once[asyncio]",
)

EXPECTED_DB07_POSTGRES_TESTS: tuple[str, ...] = (
    "test_every_step_and_grant_delta_reaches_the_exact_reviewed_state",
    "test_wrong_predecessor_and_repeated_step_change_nothing",
    "test_an_empty_database_is_not_an_incremental_baseline",
    "test_a_modified_baseline_is_rejected[stamped_without_objects]",
    "test_a_modified_baseline_is_rejected[two_revisions]",
    "test_a_modified_baseline_is_rejected[no_revision]",
    "test_a_modified_baseline_is_rejected[extra_table]",
    "test_a_modified_baseline_is_rejected[extra_sequence]",
    "test_a_modified_baseline_is_rejected[extra_type]",
    "test_a_modified_baseline_is_rejected[extra_column]",
    "test_a_modified_baseline_is_rejected[dropped_trigger]",
    "test_a_modified_baseline_is_rejected[disabled_trigger]",
    "test_a_modified_baseline_is_rejected[rls_not_forced]",
    "test_a_modified_baseline_is_rejected[dropped_policy]",
    "test_a_modified_baseline_is_rejected[changed_function]",
    "test_a_modified_baseline_is_rejected[foreign_owner]",
    "test_a_modified_baseline_is_rejected[table_grant]",
    "test_a_modified_baseline_is_rejected[column_grant]",
    "test_a_modified_baseline_is_rejected[public_grant]",
    "test_a_modified_baseline_is_rejected[default_privileges]",
    "test_the_coordination_lock_admits_one_run",
    "test_a_run_holds_the_lock_until_it_commits",
    "test_a_wrong_result_is_rolled_back[failed_statement]",
    "test_a_wrong_result_is_rolled_back[revision_not_advanced]",
    "test_a_wrong_result_is_rolled_back[unexpected_object]",
    "test_a_wrong_result_is_rolled_back[skipped_revision]",
    "test_grants_need_their_revision_authorization_and_a_clean_state",
    "test_the_grant_command_changes_nothing_in_a_dry_run_and_then_only_its_delta[catalog]",
    "test_the_grant_command_changes_nothing_in_a_dry_run_and_then_only_its_delta[audit]",
    "test_the_grant_command_applies_every_other_delta_in_order_as_on_staging",
    "test_listing_reads_fail_for_every_role_until_the_owner_set_is_granted",
    "test_the_staging_command_is_blocked_before_row_level_security",
    "test_the_seed_command_adds_the_catalog_once_and_the_runtime_role_can_read_it",
    "test_the_staging_command_stops_on_a_modified_or_locked_database",
    "test_a_runtime_role_weakened_by_a_migration_is_rolled_back[missing]",
    "test_a_runtime_role_weakened_by_a_migration_is_rolled_back[login_disabled]",
    "test_a_runtime_role_weakened_by_a_migration_is_rolled_back[superuser]",
    "test_a_runtime_role_weakened_by_a_migration_is_rolled_back[bypassrls]",
    "test_a_runtime_role_weakened_by_a_migration_is_rolled_back[createdb]",
    "test_a_runtime_role_weakened_by_a_migration_is_rolled_back[createrole]",
    "test_a_runtime_role_weakened_by_a_migration_is_rolled_back[replication]",
    "test_a_runtime_role_weakened_by_a_migration_is_rolled_back[has_memberships]",
    "test_a_runtime_role_weakened_by_a_migration_is_rolled_back[owns_objects]",
    "test_a_runtime_role_weakened_by_a_migration_is_rolled_back[connect_missing]",
    "test_a_runtime_role_weakened_by_a_migration_is_rolled_back[schema_usage_missing]",
    "test_a_runtime_role_weakened_by_a_migration_is_rolled_back[schema_create]",
    "test_a_runtime_role_weakened_by_a_migration_is_rolled_back[database_create]",
    "test_an_unsafe_runtime_role_is_detected_before_a_migration[missing]",
    "test_an_unsafe_runtime_role_is_detected_before_a_migration[login_disabled]",
    "test_an_unsafe_runtime_role_is_detected_before_a_migration[superuser]",
    "test_an_unsafe_runtime_role_is_detected_before_a_migration[bypassrls]",
    "test_an_unsafe_runtime_role_is_detected_before_a_migration[createdb]",
    "test_an_unsafe_runtime_role_is_detected_before_a_migration[createrole]",
    "test_an_unsafe_runtime_role_is_detected_before_a_migration[replication]",
    "test_an_unsafe_runtime_role_is_detected_before_a_migration[has_memberships]",
    "test_an_unsafe_runtime_role_is_detected_before_a_migration[owns_objects]",
    "test_an_unsafe_runtime_role_is_detected_before_a_migration[connect_missing]",
    "test_an_unsafe_runtime_role_is_detected_before_a_migration[schema_usage_missing]",
    "test_an_unsafe_runtime_role_is_detected_before_a_migration[schema_create]",
    "test_an_unsafe_runtime_role_is_detected_before_a_migration[database_create]",
    "test_an_unsafe_runtime_role_stops_a_run_before_the_migration",
    "test_an_unauthorized_grant_in_a_migration_is_rolled_back[table]",
    "test_an_unauthorized_grant_in_a_migration_is_rolled_back[column]",
    "test_an_unauthorized_grant_in_a_migration_is_rolled_back[function]",
    "test_an_unauthorized_grant_in_a_migration_is_rolled_back[indirect]",
    "test_an_unauthorized_grant_in_a_migration_is_rolled_back[public_table]",
    "test_an_unauthorized_grant_in_a_migration_is_rolled_back[public_column]",
    "test_an_unauthorized_grant_in_a_migration_is_rolled_back[database]",
    "test_an_unauthorized_grant_in_a_migration_is_rolled_back[system_function]",
    "test_an_unauthorized_grant_in_a_migration_is_rolled_back[other_role]",
    "test_an_unauthorized_grant_in_a_migration_is_rolled_back[grant_option]",
    "test_an_unauthorized_grant_in_a_migration_is_rolled_back[default_privileges]",
    "test_an_unauthorized_grant_in_a_migration_is_rolled_back[inherited_membership]",
    "test_an_unauthorized_grant_in_a_migration_is_rolled_back[new_role]",
    "test_an_unauthorized_grant_in_a_migration_is_rolled_back[table_owner]",
    "test_an_unauthorized_grant_in_a_migration_is_rolled_back[function_owner]",
    "test_an_unauthorized_grant_in_a_migration_is_rolled_back[schema_owner]",
    "test_an_unreviewed_privilege_removal_is_rolled_back",
    "test_only_the_exact_reviewed_grant_delta_of_a_boundary_is_accepted",
    "test_a_pre_existing_outer_privilege_stops_a_migration_and_a_grant[direct_temporary]",
    "test_a_pre_existing_outer_privilege_stops_a_migration_and_a_grant[connect_grant_option]",
    "test_a_pre_existing_outer_privilege_stops_a_migration_and_a_grant[schema_usage_grant_option]",
    "test_a_pre_existing_outer_privilege_stops_a_migration_and_a_grant[schema_create_without_usage]",
    "test_a_pre_existing_outer_privilege_stops_a_migration_and_a_grant[parameter]",
    "test_an_outer_privilege_from_a_migration_is_rejected_by_both_later_checks[direct_temporary]",
    "test_an_outer_privilege_from_a_migration_is_rejected_by_both_later_checks[connect_grant_option]",
    "test_an_outer_privilege_from_a_migration_is_rejected_by_both_later_checks[schema_usage_grant_option]",
    "test_an_outer_privilege_from_a_migration_is_rejected_by_both_later_checks[schema_create_without_usage]",
    "test_an_outer_privilege_from_a_migration_is_rejected_by_both_later_checks[parameter]",
    "test_temporary_inherited_from_public_is_accepted",
    "test_a_grant_that_removes_another_privilege_is_rolled_back[runtime_role]",
    "test_a_grant_that_removes_another_privilege_is_rolled_back[public]",
    "test_a_table_grant_may_absorb_an_allowed_column_privilege",
    "test_the_fixture_stops_before_any_write_on_a_wrong_identity[wrong_database]",
    "test_the_fixture_stops_before_any_write_on_a_wrong_identity[runtime_role_as_owner]",
    "test_the_fixture_stops_before_any_write_on_a_wrong_identity[changed_current_user]",
    "test_the_fixture_stops_before_any_write_on_a_wrong_identity[changed_session_user]",
    "test_the_fixture_stops_before_any_write_on_a_wrong_identity[owner_as_runtime_role]",
    "test_the_fixture_stops_before_any_write_on_a_wrong_identity[superuser]",
    "test_the_fixture_stops_before_any_write_on_a_wrong_identity[bypassrls]",
    "test_the_fixture_stops_before_any_write_on_a_wrong_identity[createdb]",
    "test_the_fixture_stops_before_any_write_on_a_wrong_identity[createrole]",
    "test_the_fixture_stops_before_any_write_on_a_wrong_identity[nologin]",
    "test_the_fixture_stops_before_any_write_on_a_wrong_identity[membership]",
    "test_the_fixture_stops_before_any_write_on_a_wrong_identity[schema_create]",
    "test_the_fixture_stops_before_any_write_on_a_wrong_identity[database_create]",
    "test_the_fixture_stops_before_any_write_on_a_wrong_identity[neon_settings]",
    "test_the_fixture_stops_before_any_write_on_a_wrong_identity[neon_role]",
    "test_a_production_like_fixture_target_is_rejected_without_connecting[hosted_host]",
    "test_a_production_like_fixture_target_is_rejected_without_connecting[production_database]",
    "test_a_production_like_fixture_target_is_rejected_without_connecting[redirected_host]",
    "test_a_production_like_fixture_target_is_rejected_without_connecting[several_hosts]",
    "test_the_fixture_connects_only_after_its_targets_are_validated",
    "test_an_owner_that_is_not_a_superuser_can_grant_and_seed_the_catalog[ordinary]",
    "test_an_owner_that_is_not_a_superuser_can_grant_and_seed_the_catalog[neon_like]",
    "test_an_ordinary_owner_can_run_every_step_and_the_lookups_work[ordinary]",
    "test_an_ordinary_owner_can_run_every_step_and_the_lookups_work[neon_like]",
    "test_0013_repairs_a_database_with_the_first_lookup_functions[ordinary]",
    "test_0013_repairs_a_database_with_the_first_lookup_functions[neon_like]",
    "test_array_types_are_counted_unless_their_element_belongs_to_an_extension[ordinary]",
    "test_array_types_are_counted_unless_their_element_belongs_to_an_extension[neon_like]",
)


def _parse_non_negative_int(raw: str | None, attr_name: str, *, required: bool = True) -> int:
    if raw is None:
        if required:
            raise ValueError(f"Missing required testsuite attribute: {attr_name}")
        return 0
    try:
        value = int(raw)
    except ValueError as exc:
        raise ValueError(f"Invalid testsuite attribute {attr_name}={raw!r}") from exc
    if value < 0:
        raise ValueError(f"Negative testsuite attribute {attr_name}={value}")
    return value


def _validate_pg_junit(
    xml_path: Path,
    *,
    expected_module: str,
    expected_tests: tuple[str, ...],
    suite_label: str,
    strict_identity: bool = False,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate PostgreSQL JUnit XML, module/test identities, and environment opt-in."""
    active_env = os.environ if env is None else env
    if active_env.get("T06_POSTGRES_TEST") != "1":
        raise ValueError("T06_POSTGRES_TEST must be set to '1'.")
    if not active_env.get("TEST_DATABASE_URL", "").strip():
        raise ValueError("TEST_DATABASE_URL must be configured.")
    if not active_env.get("TEST_DATABASE_NAME", "").strip():
        raise ValueError("TEST_DATABASE_NAME must be configured.")
    if not xml_path.is_file():
        raise ValueError(f"JUnit XML file not found: {xml_path}")

    try:
        root = ET.parse(xml_path).getroot()
    except ET.ParseError as exc:
        raise ValueError(f"Malformed JUnit XML: {exc}") from exc

    suites = root.findall("testsuite") if root.tag == "testsuites" else [root]
    if not suites or any(s.tag != "testsuite" for s in suites):
        raise ValueError("No valid testsuite found in JUnit XML.")

    if suite_label in {
        "T-10",
        "T-12",
        "T-13",
        "T-14P",
        "T-15",
        "T-16",
        "T-17",
        "T-18",
        "T-20",
        "T-22",
        "T-23",
        "T-24",
        "T-28",
        "T-45",
        "Reviews",
        "DB-07",
    }:
        if root.tag == "testsuites" and list(root) != suites:
            raise ValueError("Unexpected child in JUnit testsuites.")
        if len(list(root.iter("testsuite"))) != len(suites):
            raise ValueError("Unexpected nested JUnit testsuite.")
        if len(list(root.iter("testcase"))) != sum(len(s.findall("testcase")) for s in suites):
            raise ValueError("Unexpected nested JUnit testcase.")
        if root.tag == "testsuites":
            for attr in ("tests", "skipped", "errors", "failures"):
                if attr in root.attrib and _parse_non_negative_int(root.get(attr), attr) != sum(
                    _parse_non_negative_int(s.get(attr), attr) for s in suites
                ):
                    raise ValueError(f"Contradictory JUnit testsuites {attr} total.")

    if suite_label in {"T-20", "T-22", "T-23", "T-24", "T-28", "T-45", "Reviews", "DB-07"} and any(
        node.tag in ("skipped", "error", "failure") for node in root.iter()
    ):
        raise ValueError(f"Non-passing {suite_label} JUnit evidence.")

    expected_pairs = {(expected_module, name) for name in expected_tests}
    expected_names = set(expected_tests)
    passed_names: set[str] = set()
    total_tests = 0
    for suite in suites:
        cases = suite.findall("testcase")
        if strict_identity:
            suite_errors = _parse_non_negative_int(
                suite.attrib.get("errors"), "errors", required=True
            )
            suite_failures = _parse_non_negative_int(
                suite.attrib.get("failures"), "failures", required=True
            )
            suite_skipped = _parse_non_negative_int(
                suite.attrib.get("skipped"), "skipped", required=True
            )

            if suite_errors > 0 or suite_failures > 0 or suite_skipped > 0:
                raise ValueError(
                    f"{suite_label} testsuite reported non-zero errors={suite_errors}, "
                    f"failures={suite_failures}, skipped={suite_skipped}."
                )

            suite_tests = _parse_non_negative_int(suite.attrib.get("tests"), "tests", required=True)
            if suite_tests != len(cases):
                raise ValueError(
                    f"Contradictory {suite_label} testsuite total: "
                    f"tests={suite_tests} vs testcases={len(cases)}."
                )

        for case in cases:
            total_tests += 1
            classname = case.attrib.get("classname", "").strip()
            name = case.attrib.get("name", "").strip()
            if case.find("skipped") is not None:
                raise ValueError(f"Mandatory test skipped: {classname}.{name}")
            if case.find("failure") is not None:
                raise ValueError(f"Mandatory test failed: {classname}.{name}")
            if case.find("error") is not None:
                raise ValueError(f"Mandatory test errored: {classname}.{name}")

            if strict_identity or classname:
                if (classname, name) not in expected_pairs:
                    raise ValueError(
                        f"Unexpected or mismatched test identity in {suite_label} "
                        f"PostgreSQL JUnit: {classname}.{name}"
                    )
            elif name not in expected_names:
                raise ValueError(f"Unexpected test case in {suite_label} PostgreSQL JUnit: {name}")

            if name in passed_names:
                raise ValueError(
                    f"Duplicate test identity in {suite_label} PostgreSQL JUnit: {name}"
                )
            passed_names.add(name)

    missing = [req for req in expected_tests if req not in passed_names]
    if missing:
        raise ValueError(
            f"Missing mandatory {suite_label} PostgreSQL test identities: {', '.join(missing)}"
        )

    return total_tests, list(expected_tests)


def validate_t06_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-06 PostgreSQL JUnit XML and environment opt-in."""
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T06_POSTGRES_MODULE,
        expected_tests=EXPECTED_T06_POSTGRES_TESTS,
        suite_label="T-06",
        env=env,
    )


def validate_t07_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-07 PostgreSQL JUnit XML and environment opt-in."""
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T07_POSTGRES_MODULE,
        expected_tests=EXPECTED_T07_POSTGRES_TESTS,
        suite_label="T-07",
        env=env,
    )


def validate_t08_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-08 PostgreSQL JUnit XML and environment opt-in."""
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T08_POSTGRES_MODULE,
        expected_tests=EXPECTED_T08_POSTGRES_TESTS,
        suite_label="T-08",
        strict_identity=True,
        env=env,
    )


def validate_t09_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-09 PostgreSQL JUnit XML and environment opt-in."""
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T09_POSTGRES_MODULE,
        expected_tests=EXPECTED_T09_POSTGRES_TESTS,
        suite_label="T-09",
        strict_identity=True,
        env=env,
    )


def validate_t10_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-10 PostgreSQL JUnit XML and environment opt-in."""
    active_env = os.environ if env is None else env
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-10 PostgreSQL tests require the restricted runtime user.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T10_POSTGRES_MODULE,
        expected_tests=EXPECTED_T10_POSTGRES_TESTS,
        suite_label="T-10",
        strict_identity=True,
        env=env,
    )


def validate_t11_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-11 PostgreSQL JUnit XML and environment opt-in."""
    active_env = os.environ if env is None else env
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-11 PostgreSQL tests require the restricted runtime user.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T11_POSTGRES_MODULE,
        expected_tests=EXPECTED_T11_POSTGRES_TESTS,
        suite_label="T-11",
        strict_identity=True,
        env=env,
    )


def validate_t12_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-12 PostgreSQL JUnit XML and environment opt-in."""
    active_env = os.environ if env is None else env
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-12 PostgreSQL tests require the restricted runtime user.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T12_POSTGRES_MODULE,
        expected_tests=EXPECTED_T12_POSTGRES_TESTS,
        suite_label="T-12",
        strict_identity=True,
        env=env,
    )


def validate_t13_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-13 PostgreSQL JUnit XML and environment opt-in."""
    active_env = os.environ if env is None else env
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-13 PostgreSQL tests require the restricted runtime user.")
    for variable, role in (
        ("DATABASE_URL_DIRECT", "neondb_owner"),
        ("ADMIN_BOOTSTRAP_DATABASE_URL", "dormiostay_bootstrap"),
    ):
        try:
            other = validate_test_url(
                active_env.get(variable, ""), active_env.get("TEST_DATABASE_NAME")
            )
        except (ValueError, ArgumentError):
            raise ValueError(f"Unsafe disposable configuration for {variable}.") from None
        if (other.host, other.port or 5432, other.username) != (
            target.host,
            target.port or 5432,
            role,
        ):
            raise ValueError(f"Unexpected target or role for {variable}.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T13_POSTGRES_MODULE,
        expected_tests=EXPECTED_T13_POSTGRES_TESTS,
        suite_label="T-13",
        strict_identity=True,
        env=env,
    )


def validate_t14p_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-14P PostgreSQL JUnit XML and environment opt-in."""
    active_env = os.environ if env is None else env
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-14P PostgreSQL tests require the restricted runtime user.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T14P_POSTGRES_MODULE,
        expected_tests=EXPECTED_T14P_POSTGRES_TESTS,
        suite_label="T-14P",
        strict_identity=True,
        env=env,
    )


def validate_t15_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-15 PostgreSQL JUnit XML and environment opt-in."""
    active_env = os.environ if env is None else env
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-15 PostgreSQL tests require the restricted runtime user.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T15_POSTGRES_MODULE,
        expected_tests=EXPECTED_T15_POSTGRES_TESTS,
        suite_label="T-15",
        strict_identity=True,
        env=env,
    )


def validate_t16_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-16 PostgreSQL JUnit XML, opt-in, and restricted runtime user."""
    active_env = os.environ if env is None else env
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-16 PostgreSQL tests require the restricted runtime user.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T16_POSTGRES_MODULE,
        expected_tests=EXPECTED_T16_POSTGRES_TESTS,
        suite_label="T-16",
        strict_identity=True,
        env=env,
    )


def validate_t17_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-17 PostgreSQL JUnit XML, opt-in, and restricted runtime user."""
    active_env = os.environ if env is None else env
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-17 PostgreSQL tests require the restricted runtime user.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T17_POSTGRES_MODULE,
        expected_tests=EXPECTED_T17_POSTGRES_TESTS,
        suite_label="T-17",
        strict_identity=True,
        env=env,
    )


def validate_t18_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-18 PostgreSQL JUnit XML, opt-in, and restricted runtime user."""
    active_env = os.environ if env is None else env
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-18 PostgreSQL tests require the restricted runtime user.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T18_POSTGRES_MODULE,
        expected_tests=EXPECTED_T18_POSTGRES_TESTS,
        suite_label="T-18",
        strict_identity=True,
        env=env,
    )


def validate_t20_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-20 PostgreSQL JUnit XML, opt-in, and restricted runtime user."""
    active_env = os.environ if env is None else env
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-20 PostgreSQL tests require the restricted runtime user.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T20_POSTGRES_MODULE,
        expected_tests=EXPECTED_T20_POSTGRES_TESTS,
        suite_label="T-20",
        strict_identity=True,
        env=env,
    )


def validate_t22_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    active_env = os.environ if env is None else env
    if active_env.get("T06_POSTGRES_TEST") != "1":
        raise ValueError("T-22 PostgreSQL enforcement requires T06_POSTGRES_TEST=1.")
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-22 PostgreSQL tests require the restricted runtime user.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T22_POSTGRES_MODULE,
        expected_tests=EXPECTED_T22_POSTGRES_TESTS,
        suite_label="T-22",
        strict_identity=True,
        env=env,
    )


def validate_t24_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    active_env = os.environ if env is None else env
    if active_env.get("T06_POSTGRES_TEST") != "1":
        raise ValueError("T-24 PostgreSQL enforcement requires T06_POSTGRES_TEST=1.")
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-24 PostgreSQL tests require the restricted runtime user.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T24_POSTGRES_MODULE,
        expected_tests=EXPECTED_T24_POSTGRES_TESTS,
        suite_label="T-24",
        strict_identity=True,
        env=env,
    )


def validate_t27_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """T-27 runs on the restricted runtime user and its counter case on disposable Redis."""
    active_env = os.environ if env is None else env
    if active_env.get("T06_POSTGRES_TEST") != "1":
        raise ValueError("T-27 PostgreSQL enforcement requires T06_POSTGRES_TEST=1.")
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-27 PostgreSQL tests require the restricted runtime user.")
    if active_env.get("T08_REDIS_TEST") != "1":
        raise ValueError("T-27 view-counter enforcement requires T08_REDIS_TEST=1.")
    validate_disposable_redis_url(active_env.get("REDIS_URL", ""))
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T27_POSTGRES_MODULE,
        expected_tests=EXPECTED_T27_POSTGRES_TESTS,
        suite_label="T-27",
        strict_identity=True,
        env=env,
    )


def validate_t28_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """T-28 saved properties: restricted runtime user on the disposable database (no Redis)."""
    active_env = os.environ if env is None else env
    if active_env.get("T06_POSTGRES_TEST") != "1":
        raise ValueError("T-28 PostgreSQL enforcement requires T06_POSTGRES_TEST=1.")
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-28 PostgreSQL tests require the restricted runtime user.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T28_POSTGRES_MODULE,
        expected_tests=EXPECTED_T28_POSTGRES_TESTS,
        suite_label="T-28",
        strict_identity=True,
        env=env,
    )


def validate_t23_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """T-23 owner dashboard/availability: restricted runtime user on disposable DB."""
    active_env = os.environ if env is None else env
    if active_env.get("T06_POSTGRES_TEST") != "1":
        raise ValueError("T-23 PostgreSQL enforcement requires T06_POSTGRES_TEST=1.")
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-23 PostgreSQL tests require the restricted runtime user.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T23_POSTGRES_MODULE,
        expected_tests=EXPECTED_T23_POSTGRES_TESTS,
        suite_label="T-23",
        strict_identity=True,
        env=env,
    )


def validate_t29_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """T-29 visits: restricted runtime user on the disposable database (no Redis)."""
    active_env = os.environ if env is None else env
    if active_env.get("T06_POSTGRES_TEST") != "1":
        raise ValueError("T-29 PostgreSQL enforcement requires T06_POSTGRES_TEST=1.")
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-29 PostgreSQL tests require the restricted runtime user.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T29_POSTGRES_MODULE,
        expected_tests=EXPECTED_T29_POSTGRES_TESTS,
        suite_label="T-29",
        strict_identity=True,
        env=env,
    )


def validate_t31_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """T-31 notifications & event emails: restricted runtime role on disposable PostgreSQL."""
    active_env = os.environ if env is None else env
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-31 PostgreSQL tests require the restricted runtime user.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T31_POSTGRES_MODULE,
        expected_tests=EXPECTED_T31_POSTGRES_TESTS,
        suite_label="T-31",
        strict_identity=True,
        env=env,
    )


def validate_t32_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """T-32 reports and moderation: restricted runtime role on disposable PostgreSQL."""
    active_env = os.environ if env is None else env
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-32 PostgreSQL tests require the restricted runtime user.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T32_POSTGRES_MODULE,
        expected_tests=EXPECTED_T32_POSTGRES_TESTS,
        suite_label="T-32",
        strict_identity=True,
        env=env,
    )


def validate_t33_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """T-33 Admin overview and audit log: restricted runtime role on disposable PostgreSQL."""
    active_env = os.environ if env is None else env
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-33 PostgreSQL tests require the restricted runtime user.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T33_POSTGRES_MODULE,
        expected_tests=EXPECTED_T33_POSTGRES_TESTS,
        suite_label="T-33",
        strict_identity=True,
        env=env,
    )


def validate_t44_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """T-44 policy acceptances: restricted runtime role on disposable PostgreSQL."""
    active_env = os.environ if env is None else env
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-44 PostgreSQL tests require the restricted runtime user.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T44_POSTGRES_MODULE,
        expected_tests=EXPECTED_T44_POSTGRES_TESTS,
        suite_label="T-44",
        strict_identity=True,
        env=env,
    )


def validate_views_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Listing daily views: restricted runtime role on disposable PostgreSQL."""
    active_env = os.environ if env is None else env
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("Listing daily view tests require the restricted runtime user.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_VIEWS_POSTGRES_MODULE,
        expected_tests=EXPECTED_VIEWS_POSTGRES_TESTS,
        suite_label="listing daily views",
        strict_identity=True,
        env=env,
    )


def validate_t45_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """T-45 security suite: restricted runtime role plus the table owner's read-only checks."""
    active_env = os.environ if env is None else env
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
        owner = validate_test_url(
            active_env.get("DATABASE_URL_DIRECT", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("T-45 PostgreSQL tests require the restricted runtime user.")
    if owner.username == target.username or (owner.host, owner.port) != (target.host, target.port):
        raise ValueError("T-45 PostgreSQL tests require a separate owner on the same service.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_T45_POSTGRES_MODULE,
        expected_tests=EXPECTED_T45_POSTGRES_TESTS,
        suite_label="T-45",
        strict_identity=True,
        env=env,
    )


def validate_reviews_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Reviews security suite: restricted runtime role and disposable fixture owner."""
    active_env = os.environ if env is None else env
    try:
        target = validate_test_url(
            active_env.get("TEST_DATABASE_URL", ""), active_env.get("TEST_DATABASE_NAME")
        )
        owner = validate_test_url(
            active_env.get("DATABASE_URL_DIRECT", ""), active_env.get("TEST_DATABASE_NAME")
        )
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if target.username != "dormiostay_app":
        raise ValueError("Reviews PostgreSQL tests require the restricted runtime user.")
    if owner.username != "neondb_owner" or (owner.host, owner.port) != (target.host, target.port):
        raise ValueError("Reviews PostgreSQL tests require a separate owner on the same service.")
    return _validate_pg_junit(
        xml_path,
        expected_module="tests.integration.test_property_reviews_postgres",
        expected_tests=("test_property_reviews_rls_grants_and_lifecycle[asyncio]",),
        suite_label="Reviews",
        strict_identity=True,
        env=env,
    )


def validate_db07_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """DB-07 migration guard: migration owner and runtime role on one dedicated database."""
    active_env = os.environ if env is None else env
    name = active_env.get("TEST_DATABASE_NAME")
    if name != "dormiostay_t03_test_db07":
        raise ValueError("DB-07 PostgreSQL tests require their dedicated disposable database.")
    try:
        runtime = validate_test_url(active_env.get("TEST_DATABASE_URL", ""), name)
        owner = validate_test_url(active_env.get("DATABASE_URL_DIRECT", ""), name)
    except (ValueError, ArgumentError) as exc:
        raise ValueError("A safe disposable PostgreSQL test target must be configured.") from exc
    if runtime.username != "dormiostay_app" or owner.username == runtime.username:
        raise ValueError("DB-07 PostgreSQL tests require separate owner and runtime users.")
    if (owner.host, owner.port) != (runtime.host, runtime.port):
        raise ValueError("DB-07 PostgreSQL tests require one disposable PostgreSQL service.")
    return _validate_pg_junit(
        xml_path,
        expected_module=EXPECTED_DB07_POSTGRES_MODULE,
        expected_tests=EXPECTED_DB07_POSTGRES_TESTS,
        suite_label="DB-07",
        strict_identity=True,
        env=env,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Enforce mandatory PostgreSQL JUnit identities.")
    parser.add_argument(
        "--suite",
        choices=(
            "t06",
            "t07",
            "t08",
            "t09",
            "t10",
            "t11",
            "t12",
            "t13",
            "t14p",
            "t15",
            "t16",
            "t17",
            "t18",
            "t20",
            "t22",
            "t23",
            "t24",
            "t27",
            "t28",
            "t29",
            "t31",
            "t32",
            "t33",
            "t44",
            "t45",
            "reviews",
            "views",
            "db07",
        ),
        default="t06",
        help="Suite to validate (default: t06)",
    )
    parser.add_argument("xml_path", help="Path to pytest JUnit XML file")
    try:
        parsed = parser.parse_args(argv)
    except SystemExit as exc:
        return int(exc.code) if isinstance(exc.code, int) else 2

    if parsed.suite == "t06":
        validator, prefix = validate_t06_pg_junit, "T06"
    elif parsed.suite == "t07":
        validator, prefix = validate_t07_pg_junit, "T07"
    elif parsed.suite == "t08":
        validator, prefix = validate_t08_pg_junit, "T08"
    elif parsed.suite == "t09":
        validator, prefix = validate_t09_pg_junit, "T09"
    elif parsed.suite == "t10":
        validator, prefix = validate_t10_pg_junit, "T10"
    elif parsed.suite == "t11":
        validator, prefix = validate_t11_pg_junit, "T11"
    elif parsed.suite == "t12":
        validator, prefix = validate_t12_pg_junit, "T12"
    elif parsed.suite == "t13":
        validator, prefix = validate_t13_pg_junit, "T13"
    elif parsed.suite == "t14p":
        validator, prefix = validate_t14p_pg_junit, "T14P"
    elif parsed.suite == "t15":
        validator, prefix = validate_t15_pg_junit, "T15"
    elif parsed.suite == "t16":
        validator, prefix = validate_t16_pg_junit, "T16"
    elif parsed.suite == "t17":
        validator, prefix = validate_t17_pg_junit, "T17"
    elif parsed.suite == "t18":
        validator, prefix = validate_t18_pg_junit, "T18"
    elif parsed.suite == "t20":
        validator, prefix = validate_t20_pg_junit, "T20"
    elif parsed.suite == "t22":
        validator, prefix = validate_t22_pg_junit, "T22"
    elif parsed.suite == "t23":
        validator, prefix = validate_t23_pg_junit, "T23"
    elif parsed.suite == "t24":
        validator, prefix = validate_t24_pg_junit, "T24"
    elif parsed.suite == "t27":
        validator, prefix = validate_t27_pg_junit, "T27"
    elif parsed.suite == "t28":
        validator, prefix = validate_t28_pg_junit, "T28"
    elif parsed.suite == "t29":
        validator, prefix = validate_t29_pg_junit, "T29"
    elif parsed.suite == "t31":
        validator, prefix = validate_t31_pg_junit, "T31"
    elif parsed.suite == "t32":
        validator, prefix = validate_t32_pg_junit, "T32"
    elif parsed.suite == "t33":
        validator, prefix = validate_t33_pg_junit, "T33"
    elif parsed.suite == "t44":
        validator, prefix = validate_t44_pg_junit, "T44"
    elif parsed.suite == "t45":
        validator, prefix = validate_t45_pg_junit, "T45"
    elif parsed.suite == "reviews":
        validator, prefix = validate_reviews_pg_junit, "REVIEWS"
    elif parsed.suite == "views":
        validator, prefix = validate_views_pg_junit, "VIEWS"
    else:
        validator, prefix = validate_db07_pg_junit, "DB07"
    try:
        total, verified = validator(Path(parsed.xml_path))
    except ValueError as exc:
        print(f"{prefix}_PG_CI_ENFORCEMENT_FAILED: {exc}", file=sys.stderr)
        return 1
    print(f"{prefix}_PG_CI_ENFORCEMENT_PASSED: total={total}, mandatory={len(verified)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
