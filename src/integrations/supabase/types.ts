export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      agent_runs: {
        Row: {
          agent: string
          attempts: number
          complexity: number
          cost_micro_usd: number
          created_at: string
          decisions: number
          error: string | null
          id: string
          ms: number
          objections: number
          optional: boolean
          profile: string
          project_id: string | null
          status: string
          turn_id: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          agent: string
          attempts?: number
          complexity?: number
          cost_micro_usd?: number
          created_at?: string
          decisions?: number
          error?: string | null
          id?: string
          ms?: number
          objections?: number
          optional?: boolean
          profile: string
          project_id?: string | null
          status: string
          turn_id: string
          user_id?: string | null
        }
        Update: {
          agent?: string
          attempts?: number
          complexity?: number
          cost_micro_usd?: number
          created_at?: string
          decisions?: number
          error?: string | null
          id?: string
          ms?: number
          objections?: number
          optional?: boolean
          profile?: string
          project_id?: string | null
          status?: string
          turn_id?: string
          user_id?: string | null
        }
        Relationships: []
      }
      ai_call_log: {
        Row: {
          attempt_id: string | null
          attempt_state: string | null
          build_id: string | null
          cache_write_tokens: number | null
          cached_prompt_tokens: number | null
          call_class: string | null
          call_kind: string | null
          chosen_by: string | null
          completion_tokens: number | null
          cost_basis: string
          cost_source: string | null
          cost_usd_micro: number | null
          created_at: string
          error_message: string | null
          fallback_from_upstream: string | null
          fallback_number: number | null
          fallback_used: boolean
          feature: string
          files_affected: string[] | null
          files_sent: number | null
          finish_reason: string | null
          first_token_ms: number | null
          generated_files: boolean | null
          had_attachments: boolean
          id: string
          invoke_reason: string | null
          key_owner: string
          last_token_ms: number | null
          latency_ms: number | null
          model: string | null
          operation_id: string | null
          parent_stage: string | null
          phase: string | null
          project_id: string | null
          prompt_chars: number | null
          prompt_tokens: number | null
          provider: string
          purpose: string | null
          reasoning_tokens: number | null
          recovery_reason: string | null
          request_id: string | null
          revision: number | null
          session_id: string | null
          stage: string | null
          stall_ms: number | null
          static_prefix_chars: number | null
          static_prefix_hash: string | null
          status: number
          stream_outcome: string | null
          stream_total_ms: number | null
          total_tokens: number | null
          turn_id: string | null
          upstream_provider: string | null
          usage_state: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempt_id?: string | null
          attempt_state?: string | null
          build_id?: string | null
          cache_write_tokens?: number | null
          cached_prompt_tokens?: number | null
          call_class?: string | null
          call_kind?: string | null
          chosen_by?: string | null
          completion_tokens?: number | null
          cost_basis?: string
          cost_source?: string | null
          cost_usd_micro?: number | null
          created_at?: string
          error_message?: string | null
          fallback_from_upstream?: string | null
          fallback_number?: number | null
          fallback_used?: boolean
          feature: string
          files_affected?: string[] | null
          files_sent?: number | null
          finish_reason?: string | null
          first_token_ms?: number | null
          generated_files?: boolean | null
          had_attachments?: boolean
          id?: string
          invoke_reason?: string | null
          key_owner?: string
          last_token_ms?: number | null
          latency_ms?: number | null
          model?: string | null
          operation_id?: string | null
          parent_stage?: string | null
          phase?: string | null
          project_id?: string | null
          prompt_chars?: number | null
          prompt_tokens?: number | null
          provider: string
          purpose?: string | null
          reasoning_tokens?: number | null
          recovery_reason?: string | null
          request_id?: string | null
          revision?: number | null
          session_id?: string | null
          stage?: string | null
          stall_ms?: number | null
          static_prefix_chars?: number | null
          static_prefix_hash?: string | null
          status: number
          stream_outcome?: string | null
          stream_total_ms?: number | null
          total_tokens?: number | null
          turn_id?: string | null
          upstream_provider?: string | null
          usage_state?: string | null
          user_id?: string | null
        }
        Update: {
          attempt_id?: string | null
          attempt_state?: string | null
          build_id?: string | null
          cache_write_tokens?: number | null
          cached_prompt_tokens?: number | null
          call_class?: string | null
          call_kind?: string | null
          chosen_by?: string | null
          completion_tokens?: number | null
          cost_basis?: string
          cost_source?: string | null
          cost_usd_micro?: number | null
          created_at?: string
          error_message?: string | null
          fallback_from_upstream?: string | null
          fallback_number?: number | null
          fallback_used?: boolean
          feature?: string
          files_affected?: string[] | null
          files_sent?: number | null
          finish_reason?: string | null
          first_token_ms?: number | null
          generated_files?: boolean | null
          had_attachments?: boolean
          id?: string
          invoke_reason?: string | null
          key_owner?: string
          last_token_ms?: number | null
          latency_ms?: number | null
          model?: string | null
          operation_id?: string | null
          parent_stage?: string | null
          phase?: string | null
          project_id?: string | null
          prompt_chars?: number | null
          prompt_tokens?: number | null
          provider?: string
          purpose?: string | null
          reasoning_tokens?: number | null
          recovery_reason?: string | null
          request_id?: string | null
          revision?: number | null
          session_id?: string | null
          stage?: string | null
          stall_ms?: number | null
          static_prefix_chars?: number | null
          static_prefix_hash?: string | null
          status?: number
          stream_outcome?: string | null
          stream_total_ms?: number | null
          total_tokens?: number | null
          turn_id?: string | null
          upstream_provider?: string | null
          usage_state?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_call_log_operation_id_fkey"
            columns: ["operation_id"]
            isOneToOne: false
            referencedRelation: "economic_operations"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_call_outcomes: {
        Row: {
          ai_call_id: string
          autofix_count: number
          build_id: string | null
          build_status: string | null
          created_at: string
          feature: string
          files_written: number | null
          id: string
          local_verifier_errors: NonNullable<Json>
          local_verifier_pass: boolean | null
          message_id: string | null
          model: string | null
          project_id: string | null
          provider: string
          updated_at: string
          user_followup_was_fix: boolean | null
        }
        ComputedFields: never
        Insert: {
          ai_call_id: string
          autofix_count?: number
          build_id?: string | null
          build_status?: string | null
          created_at?: string
          feature: string
          files_written?: number | null
          id?: string
          local_verifier_errors?: NonNullable<Json>
          local_verifier_pass?: boolean | null
          message_id?: string | null
          model?: string | null
          project_id?: string | null
          provider: string
          updated_at?: string
          user_followup_was_fix?: boolean | null
        }
        Update: {
          ai_call_id?: string
          autofix_count?: number
          build_id?: string | null
          build_status?: string | null
          created_at?: string
          feature?: string
          files_written?: number | null
          id?: string
          local_verifier_errors?: NonNullable<Json>
          local_verifier_pass?: boolean | null
          message_id?: string | null
          model?: string | null
          project_id?: string | null
          provider?: string
          updated_at?: string
          user_followup_was_fix?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_call_outcomes_ai_call_id_fkey"
            columns: ["ai_call_id"]
            isOneToOne: false
            referencedRelation: "ai_call_log"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_provider_settings: {
        Row: {
          budget_enabled: boolean | null
          budget_models: string[] | null
          fallback_model: string | null
          feature: string
          model: string | null
          provider: string
          shadow_pct: number | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          budget_enabled?: boolean | null
          budget_models?: string[] | null
          fallback_model?: string | null
          feature: string
          model?: string | null
          provider: string
          shadow_pct?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          budget_enabled?: boolean | null
          budget_models?: string[] | null
          fallback_model?: string | null
          feature?: string
          model?: string | null
          provider?: string
          shadow_pct?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      ai_router_config: {
        Row: {
          enabled: boolean
          exploration_pct: number
          id: number
          min_samples: number
          updated_at: string
          updated_by: string | null
          window_hours: number
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          exploration_pct?: number
          id?: number
          min_samples?: number
          updated_at?: string
          updated_by?: string | null
          window_hours?: number
        }
        Update: {
          enabled?: boolean
          exploration_pct?: number
          id?: number
          min_samples?: number
          updated_at?: string
          updated_by?: string | null
          window_hours?: number
        }
        Relationships: []
      }
      backend_slots: {
        Row: {
          addon_code: string
          amount_minor: number
          consumed_by_backend_id: string | null
          created_at: string
          currency_code: string
          environment: string
          expires_at: string
          id: string
          paystack_reference: string
          project_id: string
          purchased_at: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          addon_code: string
          amount_minor: number
          consumed_by_backend_id?: string | null
          created_at?: string
          currency_code: string
          environment?: string
          expires_at: string
          id?: string
          paystack_reference: string
          project_id: string
          purchased_at?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          addon_code?: string
          amount_minor?: number
          consumed_by_backend_id?: string | null
          created_at?: string
          currency_code?: string
          environment?: string
          expires_at?: string
          id?: string
          paystack_reference?: string
          project_id?: string
          purchased_at?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      balance_alerts: {
        Row: {
          alerted_at: string | null
          last_balance: number | null
          threshold: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          alerted_at?: string | null
          last_balance?: number | null
          threshold: number
          updated_at?: string
          user_id: string
        }
        Update: {
          alerted_at?: string | null
          last_balance?: number | null
          threshold?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      benchmark_cases: {
        Row: {
          build_completed: boolean
          build_id: string | null
          case_id: string
          classification: string | null
          created_at: string
          criteria: NonNullable<Json>
          defects: NonNullable<Json>
          duration_ms: number | null
          error_message: string | null
          functional_correctness: number | null
          id: string
          project_id: string | null
          prompt: string
          regression_safety: number | null
          run_id: string
          spec_adherence: number | null
          status: string
          telemetry: NonNullable<Json>
          title: string
          visual_quality: number | null
        }
        ComputedFields: never
        Insert: {
          build_completed?: boolean
          build_id?: string | null
          case_id: string
          classification?: string | null
          created_at?: string
          criteria?: NonNullable<Json>
          defects?: NonNullable<Json>
          duration_ms?: number | null
          error_message?: string | null
          functional_correctness?: number | null
          id?: string
          project_id?: string | null
          prompt: string
          regression_safety?: number | null
          run_id: string
          spec_adherence?: number | null
          status?: string
          telemetry?: NonNullable<Json>
          title: string
          visual_quality?: number | null
        }
        Update: {
          build_completed?: boolean
          build_id?: string | null
          case_id?: string
          classification?: string | null
          created_at?: string
          criteria?: NonNullable<Json>
          defects?: NonNullable<Json>
          duration_ms?: number | null
          error_message?: string | null
          functional_correctness?: number | null
          id?: string
          project_id?: string | null
          prompt?: string
          regression_safety?: number | null
          run_id?: string
          spec_adherence?: number | null
          status?: string
          telemetry?: NonNullable<Json>
          title?: string
          visual_quality?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "benchmark_cases_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "benchmark_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      benchmark_runs: {
        Row: {
          build_completion: number | null
          completed_cases: number
          error_message: string | null
          finished_at: string | null
          functional_correctness: number | null
          id: string
          overall_score: number | null
          regression_safety: number | null
          regressions: NonNullable<Json>
          spec_adherence: number | null
          started_at: string
          status: string
          total_cases: number
          trigger: string
          visual_quality: number | null
        }
        ComputedFields: never
        Insert: {
          build_completion?: number | null
          completed_cases?: number
          error_message?: string | null
          finished_at?: string | null
          functional_correctness?: number | null
          id?: string
          overall_score?: number | null
          regression_safety?: number | null
          regressions?: NonNullable<Json>
          spec_adherence?: number | null
          started_at?: string
          status?: string
          total_cases?: number
          trigger?: string
          visual_quality?: number | null
        }
        Update: {
          build_completion?: number | null
          completed_cases?: number
          error_message?: string | null
          finished_at?: string | null
          functional_correctness?: number | null
          id?: string
          overall_score?: number | null
          regression_safety?: number | null
          regressions?: NonNullable<Json>
          spec_adherence?: number | null
          started_at?: string
          status?: string
          total_cases?: number
          trigger?: string
          visual_quality?: number | null
        }
        Relationships: []
      }
      billing_addons: {
        Row: {
          code: string
          created_at: string
          description: string | null
          duration_days: number
          is_active: boolean
          name: string
          price_cents: number
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          description?: string | null
          duration_days: number
          is_active?: boolean
          name: string
          price_cents: number
          sort_order?: number
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          description?: string | null
          duration_days?: number
          is_active?: boolean
          name?: string
          price_cents?: number
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      billing_currencies: {
        Row: {
          code: string
          created_at: string
          is_active: boolean
          name: string
          paystack_supported: boolean
          sort_order: number
          symbol: string
          updated_at: string
          usd_rate: number
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          is_active?: boolean
          name: string
          paystack_supported?: boolean
          sort_order?: number
          symbol: string
          updated_at?: string
          usd_rate?: number
        }
        Update: {
          code?: string
          created_at?: string
          is_active?: boolean
          name?: string
          paystack_supported?: boolean
          sort_order?: number
          symbol?: string
          updated_at?: string
          usd_rate?: number
        }
        Relationships: []
      }
      billing_plans: {
        Row: {
          code: string
          created_at: string
          daily_free_credits: number
          features: NonNullable<Json>
          is_active: boolean
          monthly_credits: number
          monthly_free_cap: number | null
          name: string
          paystack_interval: string
          paystack_plan_code_ghs: string | null
          paystack_plan_code_kes: string | null
          paystack_plan_code_ngn: string | null
          paystack_plan_code_usd: string | null
          paystack_plan_code_zar: string | null
          price_cents: number
          sort_order: number
          stripe_price_id: string | null
          tier: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          daily_free_credits?: number
          features?: NonNullable<Json>
          is_active?: boolean
          monthly_credits?: number
          monthly_free_cap?: number | null
          name: string
          paystack_interval?: string
          paystack_plan_code_ghs?: string | null
          paystack_plan_code_kes?: string | null
          paystack_plan_code_ngn?: string | null
          paystack_plan_code_usd?: string | null
          paystack_plan_code_zar?: string | null
          price_cents?: number
          sort_order?: number
          stripe_price_id?: string | null
          tier: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          daily_free_credits?: number
          features?: NonNullable<Json>
          is_active?: boolean
          monthly_credits?: number
          monthly_free_cap?: number | null
          name?: string
          paystack_interval?: string
          paystack_plan_code_ghs?: string | null
          paystack_plan_code_kes?: string | null
          paystack_plan_code_ngn?: string | null
          paystack_plan_code_usd?: string | null
          paystack_plan_code_zar?: string | null
          price_cents?: number
          sort_order?: number
          stripe_price_id?: string | null
          tier?: string
          updated_at?: string
        }
        Relationships: []
      }
      billing_price_overrides: {
        Row: {
          amount_minor: number
          currency_code: string
          item_code: string
          item_kind: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_minor: number
          currency_code: string
          item_code: string
          item_kind: string
          updated_at?: string
        }
        Update: {
          amount_minor?: number
          currency_code?: string
          item_code?: string
          item_kind?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_price_overrides_currency_code_fkey"
            columns: ["currency_code"]
            isOneToOne: false
            referencedRelation: "billing_currencies"
            referencedColumns: ["code"]
          },
        ]
      }
      build_checkpoints: {
        Row: {
          base_revision: number | null
          closed_at: string | null
          created_at: string
          id: string
          origin_turn_id: string
          pages: NonNullable<Json>
          planned: NonNullable<Json>
          preserved: NonNullable<Json>
          project_id: string
          remaining: NonNullable<Json>
          request: string
          resume_count: number
          shell: Json | null
          stage: string
          status: string
          terminal_outcome: string | null
          turn_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          base_revision?: number | null
          closed_at?: string | null
          created_at?: string
          id?: string
          origin_turn_id: string
          pages?: NonNullable<Json>
          planned?: NonNullable<Json>
          preserved?: NonNullable<Json>
          project_id: string
          remaining?: NonNullable<Json>
          request?: string
          resume_count?: number
          shell?: Json | null
          stage?: string
          status?: string
          terminal_outcome?: string | null
          turn_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          base_revision?: number | null
          closed_at?: string | null
          created_at?: string
          id?: string
          origin_turn_id?: string
          pages?: NonNullable<Json>
          planned?: NonNullable<Json>
          preserved?: NonNullable<Json>
          project_id?: string
          remaining?: NonNullable<Json>
          request?: string
          resume_count?: number
          shell?: Json | null
          stage?: string
          status?: string
          terminal_outcome?: string | null
          turn_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "build_checkpoints_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      coffee_tips: {
        Row: {
          amount_minor: number
          chain: string | null
          created_at: string
          currency_code: string
          environment: string | null
          id: string
          message: string | null
          method: string
          paid_at: string | null
          reference: string
          status: string
          supporter_email: string
          supporter_name: string | null
          tx_hash: string | null
          wallet_address: string | null
        }
        ComputedFields: never
        Insert: {
          amount_minor: number
          chain?: string | null
          created_at?: string
          currency_code: string
          environment?: string | null
          id?: string
          message?: string | null
          method?: string
          paid_at?: string | null
          reference: string
          status?: string
          supporter_email: string
          supporter_name?: string | null
          tx_hash?: string | null
          wallet_address?: string | null
        }
        Update: {
          amount_minor?: number
          chain?: string | null
          created_at?: string
          currency_code?: string
          environment?: string | null
          id?: string
          message?: string | null
          method?: string
          paid_at?: string | null
          reference?: string
          status?: string
          supporter_email?: string
          supporter_name?: string | null
          tx_hash?: string | null
          wallet_address?: string | null
        }
        Relationships: []
      }
      cost_events: {
        Row: {
          attribution: string | null
          build_id: string | null
          category: string
          cost_basis: string
          cost_usd: number | null
          created_at: string
          failed_work: boolean
          funded_by: string | null
          id: string
          metadata: NonNullable<Json>
          operation_id: string | null
          project_id: string | null
          provider: string | null
          quantity: number | null
          resource: string | null
          revision: number | null
          source_ref: string | null
          stage: string | null
          turn_id: string | null
          unit: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          attribution?: string | null
          build_id?: string | null
          category: string
          cost_basis: string
          cost_usd?: number | null
          created_at?: string
          failed_work?: boolean
          funded_by?: string | null
          id?: string
          metadata?: NonNullable<Json>
          operation_id?: string | null
          project_id?: string | null
          provider?: string | null
          quantity?: number | null
          resource?: string | null
          revision?: number | null
          source_ref?: string | null
          stage?: string | null
          turn_id?: string | null
          unit?: string | null
          user_id?: string | null
        }
        Update: {
          attribution?: string | null
          build_id?: string | null
          category?: string
          cost_basis?: string
          cost_usd?: number | null
          created_at?: string
          failed_work?: boolean
          funded_by?: string | null
          id?: string
          metadata?: NonNullable<Json>
          operation_id?: string | null
          project_id?: string | null
          provider?: string | null
          quantity?: number | null
          resource?: string | null
          revision?: number | null
          source_ref?: string | null
          stage?: string | null
          turn_id?: string | null
          unit?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cost_events_operation_id_fkey"
            columns: ["operation_id"]
            isOneToOne: false
            referencedRelation: "economic_operations"
            referencedColumns: ["id"]
          },
        ]
      }
      credit_ledger: {
        Row: {
          attribution: string | null
          balance_after: number
          created_at: string
          credit_purpose: string | null
          delta: number
          id: string
          metadata: NonNullable<Json>
          operation_id: string | null
          project_id: string | null
          reason: string
          turn_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attribution?: string | null
          balance_after: number
          created_at?: string
          credit_purpose?: string | null
          delta: number
          id?: string
          metadata?: NonNullable<Json>
          operation_id?: string | null
          project_id?: string | null
          reason: string
          turn_id?: string | null
          user_id: string
        }
        Update: {
          attribution?: string | null
          balance_after?: number
          created_at?: string
          credit_purpose?: string | null
          delta?: number
          id?: string
          metadata?: NonNullable<Json>
          operation_id?: string | null
          project_id?: string | null
          reason?: string
          turn_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "credit_ledger_operation_id_fkey"
            columns: ["operation_id"]
            isOneToOne: false
            referencedRelation: "economic_operations"
            referencedColumns: ["id"]
          },
        ]
      }
      credit_packs: {
        Row: {
          code: string
          created_at: string
          credits: number
          is_active: boolean
          name: string
          price_cents: number
          sort_order: number
          stripe_price_id: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          credits: number
          is_active?: boolean
          name: string
          price_cents: number
          sort_order?: number
          stripe_price_id?: string | null
        }
        Update: {
          code?: string
          created_at?: string
          credits?: number
          is_active?: boolean
          name?: string
          price_cents?: number
          sort_order?: number
          stripe_price_id?: string | null
        }
        Relationships: []
      }
      credit_paused_turns: {
        Row: {
          baseline_hash: string
          candidate_files: NonNullable<Json>
          claimed_at: string | null
          completed_at: string | null
          created_at: string
          id: string
          last_error: string | null
          original_request: string
          project_id: string
          required_credits: number
          result_payload: NonNullable<Json>
          status: string
          turn_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          baseline_hash: string
          candidate_files: NonNullable<Json>
          claimed_at?: string | null
          completed_at?: string | null
          created_at?: string
          id?: string
          last_error?: string | null
          original_request?: string
          project_id: string
          required_credits: number
          result_payload?: NonNullable<Json>
          status?: string
          turn_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          baseline_hash?: string
          candidate_files?: NonNullable<Json>
          claimed_at?: string | null
          completed_at?: string | null
          created_at?: string
          id?: string
          last_error?: string | null
          original_request?: string
          project_id?: string
          required_credits?: number
          result_payload?: NonNullable<Json>
          status?: string
          turn_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "credit_paused_turns_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "credit_paused_turns_turn_id_fkey"
            columns: ["turn_id"]
            isOneToOne: true
            referencedRelation: "turns"
            referencedColumns: ["id"]
          },
        ]
      }
      crypto_payments: {
        Row: {
          admin_note: string | null
          amount_sent: number | null
          asset: string
          chain: string
          confirmations: number | null
          created_at: string
          credited_at: string | null
          detected_usd_cents: number | null
          environment: string
          id: string
          item_code: string
          last_checked_at: string | null
          purpose: string
          receipt_email_sent_at: string | null
          reference: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          tx_hash: string
          usd_amount_cents: number
          user_id: string
          verify_attempts: number
          verify_note: string | null
          wallet_address: string
        }
        ComputedFields: never
        Insert: {
          admin_note?: string | null
          amount_sent?: number | null
          asset: string
          chain: string
          confirmations?: number | null
          created_at?: string
          credited_at?: string | null
          detected_usd_cents?: number | null
          environment?: string
          id?: string
          item_code: string
          last_checked_at?: string | null
          purpose: string
          receipt_email_sent_at?: string | null
          reference: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          tx_hash: string
          usd_amount_cents: number
          user_id: string
          verify_attempts?: number
          verify_note?: string | null
          wallet_address: string
        }
        Update: {
          admin_note?: string | null
          amount_sent?: number | null
          asset?: string
          chain?: string
          confirmations?: number | null
          created_at?: string
          credited_at?: string | null
          detected_usd_cents?: number | null
          environment?: string
          id?: string
          item_code?: string
          last_checked_at?: string | null
          purpose?: string
          receipt_email_sent_at?: string | null
          reference?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          tx_hash?: string
          usd_amount_cents?: number
          user_id?: string
          verify_attempts?: number
          verify_note?: string | null
          wallet_address?: string
        }
        Relationships: []
      }
      design_pictures: {
        Row: {
          active: boolean
          aspect_ratio: string
          colors: string[]
          created_at: string
          has_people: boolean
          id: string
          industry: string | null
          license: string
          location: string | null
          mood: string | null
          orientation: string
          source: string
          style: string | null
          subject: string
          tags: string[]
          tone: string | null
          updated_at: string
          url: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          aspect_ratio?: string
          colors?: string[]
          created_at?: string
          has_people?: boolean
          id?: string
          industry?: string | null
          license?: string
          location?: string | null
          mood?: string | null
          orientation?: string
          source?: string
          style?: string | null
          subject: string
          tags?: string[]
          tone?: string | null
          updated_at?: string
          url: string
        }
        Update: {
          active?: boolean
          aspect_ratio?: string
          colors?: string[]
          created_at?: string
          has_people?: boolean
          id?: string
          industry?: string | null
          license?: string
          location?: string | null
          mood?: string | null
          orientation?: string
          source?: string
          style?: string | null
          subject?: string
          tags?: string[]
          tone?: string | null
          updated_at?: string
          url?: string
        }
        Relationships: []
      }
      developer_api_keys: {
        Row: {
          created_at: string
          id: string
          key_hash: string
          key_prefix: string
          last_used_at: string | null
          name: string
          owner_label: string | null
          revoked_at: string | null
          scopes: string[]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          key_hash: string
          key_prefix: string
          last_used_at?: string | null
          name: string
          owner_label?: string | null
          revoked_at?: string | null
          scopes?: string[]
        }
        Update: {
          created_at?: string
          id?: string
          key_hash?: string
          key_prefix?: string
          last_used_at?: string | null
          name?: string
          owner_label?: string | null
          revoked_at?: string | null
          scopes?: string[]
        }
        Relationships: []
      }
      developer_key_projects: {
        Row: {
          created_at: string
          key_id: string
          project_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          key_id: string
          project_id: string
        }
        Update: {
          created_at?: string
          key_id?: string
          project_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "developer_key_projects_key_id_fkey"
            columns: ["key_id"]
            isOneToOne: false
            referencedRelation: "developer_api_keys"
            referencedColumns: ["id"]
          },
        ]
      }
      domain_renewals: {
        Row: {
          charged_cents: number | null
          created_at: string
          credit_ledger_id: string | null
          credits: number | null
          error_code: string | null
          error_message: string | null
          hostname: string
          id: string
          new_expires_at: string | null
          payer: string
          prior_expires_at: string | null
          purchased_domain_id: string
          status: string
          trigger: string
          wholesale_cents: number | null
          years: number
        }
        ComputedFields: never
        Insert: {
          charged_cents?: number | null
          created_at?: string
          credit_ledger_id?: string | null
          credits?: number | null
          error_code?: string | null
          error_message?: string | null
          hostname: string
          id?: string
          new_expires_at?: string | null
          payer: string
          prior_expires_at?: string | null
          purchased_domain_id: string
          status: string
          trigger: string
          wholesale_cents?: number | null
          years: number
        }
        Update: {
          charged_cents?: number | null
          created_at?: string
          credit_ledger_id?: string | null
          credits?: number | null
          error_code?: string | null
          error_message?: string | null
          hostname?: string
          id?: string
          new_expires_at?: string | null
          payer?: string
          prior_expires_at?: string | null
          purchased_domain_id?: string
          status?: string
          trigger?: string
          wholesale_cents?: number | null
          years?: number
        }
        Relationships: [
          {
            foreignKeyName: "domain_renewals_purchased_domain_id_fkey"
            columns: ["purchased_domain_id"]
            isOneToOne: false
            referencedRelation: "purchased_domains"
            referencedColumns: ["id"]
          },
        ]
      }
      domain_slots: {
        Row: {
          addon_code: string
          amount_minor: number
          consumed_by_domain_id: string | null
          created_at: string
          currency_code: string
          environment: string
          expires_at: string
          id: string
          paystack_reference: string
          project_id: string
          purchased_at: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          addon_code: string
          amount_minor: number
          consumed_by_domain_id?: string | null
          created_at?: string
          currency_code: string
          environment?: string
          expires_at: string
          id?: string
          paystack_reference: string
          project_id: string
          purchased_at?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          addon_code?: string
          amount_minor?: number
          consumed_by_domain_id?: string | null
          created_at?: string
          currency_code?: string
          environment?: string
          expires_at?: string
          id?: string
          paystack_reference?: string
          project_id?: string
          purchased_at?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "domain_slots_addon_code_fkey"
            columns: ["addon_code"]
            isOneToOne: false
            referencedRelation: "billing_addons"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "domain_slots_consumed_by_domain_id_fkey"
            columns: ["consumed_by_domain_id"]
            isOneToOne: false
            referencedRelation: "project_domains"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "domain_slots_currency_code_fkey"
            columns: ["currency_code"]
            isOneToOne: false
            referencedRelation: "billing_currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "domain_slots_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      economic_operations: {
        Row: {
          attribution: string
          base_revision: number | null
          build_attempts: number
          build_revision: number | null
          committed_revision: number | null
          created_at: string
          credit_purpose: string
          credits_charged: number
          credits_estimated: number | null
          credits_refunded: number
          credits_reserved: number | null
          economics_cohort: string | null
          failure_class: string | null
          free_credits_charged: number
          id: string
          metadata: NonNullable<Json>
          operation_type: string
          outcome: string | null
          paid_credits_charged: number
          project_id: string
          published_revision: number | null
          settlement_state: string
          turn_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attribution?: string
          base_revision?: number | null
          build_attempts?: number
          build_revision?: number | null
          committed_revision?: number | null
          created_at?: string
          credit_purpose?: string
          credits_charged?: number
          credits_estimated?: number | null
          credits_refunded?: number
          credits_reserved?: number | null
          economics_cohort?: string | null
          failure_class?: string | null
          free_credits_charged?: number
          id?: string
          metadata?: NonNullable<Json>
          operation_type?: string
          outcome?: string | null
          paid_credits_charged?: number
          project_id: string
          published_revision?: number | null
          settlement_state?: string
          turn_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          attribution?: string
          base_revision?: number | null
          build_attempts?: number
          build_revision?: number | null
          committed_revision?: number | null
          created_at?: string
          credit_purpose?: string
          credits_charged?: number
          credits_estimated?: number | null
          credits_refunded?: number
          credits_reserved?: number | null
          economics_cohort?: string | null
          failure_class?: string | null
          free_credits_charged?: number
          id?: string
          metadata?: NonNullable<Json>
          operation_type?: string
          outcome?: string | null
          paid_credits_charged?: number
          project_id?: string
          published_revision?: number | null
          settlement_state?: string
          turn_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "economic_operations_turn_id_fkey"
            columns: ["turn_id"]
            isOneToOne: true
            referencedRelation: "turns"
            referencedColumns: ["id"]
          },
        ]
      }
      economics_config: {
        Row: {
          description: string | null
          key: string
          unit: string
          updated_at: string
          value: number
        }
        ComputedFields: never
        Insert: {
          description?: string | null
          key: string
          unit?: string
          updated_at?: string
          value: number
        }
        Update: {
          description?: string | null
          key?: string
          unit?: string
          updated_at?: string
          value?: number
        }
        Relationships: []
      }
      email_send_log: {
        Row: {
          created_at: string
          error_message: string | null
          id: string
          message_id: string | null
          metadata: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email?: string
          status?: string
          template_name?: string
        }
        Relationships: []
      }
      email_send_state: {
        Row: {
          auth_email_ttl_minutes: number
          batch_size: number
          id: number
          retry_after_until: string | null
          send_delay_ms: number
          transactional_email_ttl_minutes: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Update: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Relationships: []
      }
      email_unsubscribe_tokens: {
        Row: {
          created_at: string
          email: string
          id: string
          token: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          token: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          token?: string
          used_at?: string | null
        }
        Relationships: []
      }
      generated_pictures: {
        Row: {
          active: boolean
          aspect_ratio: string
          cache_key: string | null
          category: string | null
          created_at: string
          height: number | null
          id: string
          industry: string | null
          model: string | null
          mood: string | null
          orientation: string
          owner_id: string | null
          project_id: string | null
          prompt: string
          provider: string | null
          shared: boolean
          style: string | null
          subject: string
          tags: string[]
          turn_id: string | null
          updated_at: string
          url: string
          visual_traits: string[]
          width: number | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          aspect_ratio?: string
          cache_key?: string | null
          category?: string | null
          created_at?: string
          height?: number | null
          id?: string
          industry?: string | null
          model?: string | null
          mood?: string | null
          orientation?: string
          owner_id?: string | null
          project_id?: string | null
          prompt: string
          provider?: string | null
          shared?: boolean
          style?: string | null
          subject?: string
          tags?: string[]
          turn_id?: string | null
          updated_at?: string
          url: string
          visual_traits?: string[]
          width?: number | null
        }
        Update: {
          active?: boolean
          aspect_ratio?: string
          cache_key?: string | null
          category?: string | null
          created_at?: string
          height?: number | null
          id?: string
          industry?: string | null
          model?: string | null
          mood?: string | null
          orientation?: string
          owner_id?: string | null
          project_id?: string | null
          prompt?: string
          provider?: string | null
          shared?: boolean
          style?: string | null
          subject?: string
          tags?: string[]
          turn_id?: string | null
          updated_at?: string
          url?: string
          visual_traits?: string[]
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "generated_pictures_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      infra_services: {
        Row: {
          allocation_method: string | null
          confidence: string
          created_at: string
          id: string
          monthly_fixed_usd: number | null
          notes: string | null
          per_turn_allocation_possible: boolean
          plan: string | null
          service: string
          updated_at: string
          usage_components: string | null
          usage_metrics: string | null
        }
        ComputedFields: never
        Insert: {
          allocation_method?: string | null
          confidence?: string
          created_at?: string
          id?: string
          monthly_fixed_usd?: number | null
          notes?: string | null
          per_turn_allocation_possible?: boolean
          plan?: string | null
          service: string
          updated_at?: string
          usage_components?: string | null
          usage_metrics?: string | null
        }
        Update: {
          allocation_method?: string | null
          confidence?: string
          created_at?: string
          id?: string
          monthly_fixed_usd?: number | null
          notes?: string | null
          per_turn_allocation_possible?: boolean
          plan?: string | null
          service?: string
          updated_at?: string
          usage_components?: string | null
          usage_metrics?: string | null
        }
        Relationships: []
      }
      integration_docs_cache: {
        Row: {
          display_name: string
          docs_url: string | null
          fetched_at: string
          hit_count: number
          homepage_url: string | null
          id: string
          meta: NonNullable<Json>
          npm_package: string | null
          prompt_block: string
          refreshed_at: string
          required_secrets: NonNullable<Json>
          service_slug: string
          source: string
        }
        ComputedFields: never
        Insert: {
          display_name: string
          docs_url?: string | null
          fetched_at?: string
          hit_count?: number
          homepage_url?: string | null
          id?: string
          meta?: NonNullable<Json>
          npm_package?: string | null
          prompt_block: string
          refreshed_at?: string
          required_secrets?: NonNullable<Json>
          service_slug: string
          source: string
        }
        Update: {
          display_name?: string
          docs_url?: string | null
          fetched_at?: string
          hit_count?: number
          homepage_url?: string | null
          id?: string
          meta?: NonNullable<Json>
          npm_package?: string | null
          prompt_block?: string
          refreshed_at?: string
          required_secrets?: NonNullable<Json>
          service_slug?: string
          source?: string
        }
        Relationships: []
      }
      invest_pledges: {
        Row: {
          amount_usd_intended: number | null
          contact_pref: string | null
          created_at: string
          email: string
          id: string
          ip: unknown
          name: string
          note: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          amount_usd_intended?: number | null
          contact_pref?: string | null
          created_at?: string
          email: string
          id?: string
          ip?: unknown
          name: string
          note?: string | null
          user_agent?: string | null
        }
        Update: {
          amount_usd_intended?: number | null
          contact_pref?: string | null
          created_at?: string
          email?: string
          id?: string
          ip?: unknown
          name?: string
          note?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
      labs_flags: {
        Row: {
          created_at: string
          flags: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          flags?: NonNullable<Json>
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          flags?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      marketplace_config: {
        Row: {
          commission_bps: number
          id: boolean
          min_payout_cents: number
          payouts_enabled: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          commission_bps?: number
          id?: boolean
          min_payout_cents?: number
          payouts_enabled?: boolean
          updated_at?: string
        }
        Update: {
          commission_bps?: number
          id?: boolean
          min_payout_cents?: number
          payouts_enabled?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      marketplace_earnings: {
        Row: {
          commission_cents: number
          created_at: string
          creator_id: string
          gross_cents: number
          id: string
          listing_id: string | null
          listing_slug: string
          net_cents: number
          payout_id: string | null
          payout_state: string
          purchase_id: string
        }
        ComputedFields: never
        Insert: {
          commission_cents?: number
          created_at?: string
          creator_id: string
          gross_cents?: number
          id?: string
          listing_id?: string | null
          listing_slug?: string
          net_cents?: number
          payout_id?: string | null
          payout_state?: string
          purchase_id: string
        }
        Update: {
          commission_cents?: number
          created_at?: string
          creator_id?: string
          gross_cents?: number
          id?: string
          listing_id?: string | null
          listing_slug?: string
          net_cents?: number
          payout_id?: string | null
          payout_state?: string
          purchase_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "marketplace_earnings_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "marketplace_listings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketplace_earnings_payout_fk"
            columns: ["payout_id"]
            isOneToOne: false
            referencedRelation: "marketplace_payouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketplace_earnings_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: true
            referencedRelation: "marketplace_purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      marketplace_licenses: {
        Row: {
          code: string
          created_at: string
          is_public: boolean
          name: string
          redistribute_allowed: boolean
          resale_allowed: boolean
          rights: string[]
          sort_order: number
          summary: string
          white_label_allowed: boolean
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          is_public?: boolean
          name: string
          redistribute_allowed?: boolean
          resale_allowed?: boolean
          rights?: string[]
          sort_order?: number
          summary: string
          white_label_allowed?: boolean
        }
        Update: {
          code?: string
          created_at?: string
          is_public?: boolean
          name?: string
          redistribute_allowed?: boolean
          resale_allowed?: boolean
          rights?: string[]
          sort_order?: number
          summary?: string
          white_label_allowed?: boolean
        }
        Relationships: []
      }
      marketplace_listings: {
        Row: {
          category: string
          cover_url: string | null
          created_at: string
          creator_id: string
          currency_code: string
          demo_url: string | null
          description: string
          file_count: number
          id: string
          license_code: string
          open_count: number
          pitch: string
          price_minor: number
          project_id: string | null
          published_at: string | null
          rating_avg: number
          rating_count: number
          review_note: string | null
          sales_count: number
          screenshots: string[]
          slug: string
          source_files: NonNullable<Json>
          source_version_id: string | null
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category?: string
          cover_url?: string | null
          created_at?: string
          creator_id: string
          currency_code?: string
          demo_url?: string | null
          description?: string
          file_count?: number
          id?: string
          license_code?: string
          open_count?: number
          pitch?: string
          price_minor?: number
          project_id?: string | null
          published_at?: string | null
          rating_avg?: number
          rating_count?: number
          review_note?: string | null
          sales_count?: number
          screenshots?: string[]
          slug: string
          source_files?: NonNullable<Json>
          source_version_id?: string | null
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          category?: string
          cover_url?: string | null
          created_at?: string
          creator_id?: string
          currency_code?: string
          demo_url?: string | null
          description?: string
          file_count?: number
          id?: string
          license_code?: string
          open_count?: number
          pitch?: string
          price_minor?: number
          project_id?: string | null
          published_at?: string | null
          rating_avg?: number
          rating_count?: number
          review_note?: string | null
          sales_count?: number
          screenshots?: string[]
          slug?: string
          source_files?: NonNullable<Json>
          source_version_id?: string | null
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "marketplace_listings_license_code_fkey"
            columns: ["license_code"]
            isOneToOne: false
            referencedRelation: "marketplace_licenses"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "marketplace_listings_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketplace_listings_source_version_id_fkey"
            columns: ["source_version_id"]
            isOneToOne: false
            referencedRelation: "project_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      marketplace_payouts: {
        Row: {
          admin_note: string | null
          amount_cents: number
          creator_id: string
          decided_at: string | null
          destination: string
          id: string
          method: string
          paid_at: string | null
          requested_at: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_note?: string | null
          amount_cents: number
          creator_id: string
          decided_at?: string | null
          destination: string
          id?: string
          method?: string
          paid_at?: string | null
          requested_at?: string
          status?: string
          updated_at?: string
        }
        Update: {
          admin_note?: string | null
          amount_cents?: number
          creator_id?: string
          decided_at?: string | null
          destination?: string
          id?: string
          method?: string
          paid_at?: string | null
          requested_at?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      marketplace_purchases: {
        Row: {
          buyer_id: string
          created_at: string
          creator_id: string
          creator_net_cents: number
          currency_code: string
          id: string
          license_code: string
          listing_id: string
          listing_slug: string
          listing_title: string
          platform_fee_cents: number
          price_minor: number
          reference: string | null
          source: string
          usd_amount_cents: number
        }
        ComputedFields: never
        Insert: {
          buyer_id: string
          created_at?: string
          creator_id: string
          creator_net_cents?: number
          currency_code?: string
          id?: string
          license_code: string
          listing_id: string
          listing_slug: string
          listing_title: string
          platform_fee_cents?: number
          price_minor?: number
          reference?: string | null
          source?: string
          usd_amount_cents?: number
        }
        Update: {
          buyer_id?: string
          created_at?: string
          creator_id?: string
          creator_net_cents?: number
          currency_code?: string
          id?: string
          license_code?: string
          listing_id?: string
          listing_slug?: string
          listing_title?: string
          platform_fee_cents?: number
          price_minor?: number
          reference?: string | null
          source?: string
          usd_amount_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "marketplace_purchases_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "marketplace_listings"
            referencedColumns: ["id"]
          },
        ]
      }
      marketplace_reviews: {
        Row: {
          body: string
          created_at: string
          id: string
          listing_id: string
          listing_slug: string
          rating: number
          reviewer_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          created_at?: string
          id?: string
          listing_id: string
          listing_slug: string
          rating: number
          reviewer_id: string
          updated_at?: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          listing_id?: string
          listing_slug?: string
          rating?: number
          reviewer_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "marketplace_reviews_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "marketplace_listings"
            referencedColumns: ["id"]
          },
        ]
      }
      message_drafts: {
        Row: {
          partial_content: string
          partial_plan: string
          partial_recap: string
          project_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          partial_content?: string
          partial_plan?: string
          partial_recap?: string
          project_id: string
          updated_at?: string
        }
        Update: {
          partial_content?: string
          partial_plan?: string
          partial_recap?: string
          project_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_drafts_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: true
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          content: string
          created_at: string
          id: string
          project_id: string
          role: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          project_id: string
          role: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          project_id?: string
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      mobile_apps: {
        Row: {
          bundle_id: string | null
          codemagic_app_id: string | null
          created_at: string
          default_branch: string
          github_default_branch: string
          github_repo: string | null
          id: string
          latest_build_id: string | null
          project_id: string
          signing_profile_id: string | null
          updated_at: string
          workflow_id: string
        }
        ComputedFields: never
        Insert: {
          bundle_id?: string | null
          codemagic_app_id?: string | null
          created_at?: string
          default_branch?: string
          github_default_branch?: string
          github_repo?: string | null
          id?: string
          latest_build_id?: string | null
          project_id: string
          signing_profile_id?: string | null
          updated_at?: string
          workflow_id?: string
        }
        Update: {
          bundle_id?: string | null
          codemagic_app_id?: string | null
          created_at?: string
          default_branch?: string
          github_default_branch?: string
          github_repo?: string | null
          id?: string
          latest_build_id?: string | null
          project_id?: string
          signing_profile_id?: string | null
          updated_at?: string
          workflow_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mobile_apps_latest_build_fk"
            columns: ["latest_build_id"]
            isOneToOne: false
            referencedRelation: "mobile_builds"
            referencedColumns: ["id"]
          },
        ]
      }
      mobile_builds: {
        Row: {
          actual_cost_usd: number | null
          artifact_url: string | null
          codemagic_build_id: string | null
          created_at: string
          error_message: string | null
          estimated_cost_usd: number
          finished_at: string | null
          id: string
          kind: string
          mobile_app_id: string
          platform: string
          project_id: string
          signing_profile_id: string | null
          started_at: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actual_cost_usd?: number | null
          artifact_url?: string | null
          codemagic_build_id?: string | null
          created_at?: string
          error_message?: string | null
          estimated_cost_usd?: number
          finished_at?: string | null
          id?: string
          kind: string
          mobile_app_id: string
          platform: string
          project_id: string
          signing_profile_id?: string | null
          started_at?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          actual_cost_usd?: number | null
          artifact_url?: string | null
          codemagic_build_id?: string | null
          created_at?: string
          error_message?: string | null
          estimated_cost_usd?: number
          finished_at?: string | null
          id?: string
          kind?: string
          mobile_app_id?: string
          platform?: string
          project_id?: string
          signing_profile_id?: string | null
          started_at?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mobile_builds_mobile_app_id_fkey"
            columns: ["mobile_app_id"]
            isOneToOne: false
            referencedRelation: "mobile_apps"
            referencedColumns: ["id"]
          },
        ]
      }
      mobile_signing_profiles: {
        Row: {
          android_key_alias: string | null
          android_key_password_ciphertext: string | null
          android_keystore_ciphertext: string | null
          android_keystore_password_ciphertext: string | null
          android_play_service_account_ciphertext: string | null
          apple_app_store_connect_issuer_id: string | null
          apple_app_store_connect_key_ciphertext: string | null
          apple_app_store_connect_key_id: string | null
          apple_bundle_id: string | null
          apple_p12_ciphertext: string | null
          apple_p12_not_after: string | null
          apple_p12_password_ciphertext: string | null
          apple_provisioning_profile_ciphertext: string | null
          apple_provisioning_profile_not_after: string | null
          apple_team_id: string | null
          created_at: string
          id: string
          project_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          android_key_alias?: string | null
          android_key_password_ciphertext?: string | null
          android_keystore_ciphertext?: string | null
          android_keystore_password_ciphertext?: string | null
          android_play_service_account_ciphertext?: string | null
          apple_app_store_connect_issuer_id?: string | null
          apple_app_store_connect_key_ciphertext?: string | null
          apple_app_store_connect_key_id?: string | null
          apple_bundle_id?: string | null
          apple_p12_ciphertext?: string | null
          apple_p12_not_after?: string | null
          apple_p12_password_ciphertext?: string | null
          apple_provisioning_profile_ciphertext?: string | null
          apple_provisioning_profile_not_after?: string | null
          apple_team_id?: string | null
          created_at?: string
          id?: string
          project_id: string
          updated_at?: string
        }
        Update: {
          android_key_alias?: string | null
          android_key_password_ciphertext?: string | null
          android_keystore_ciphertext?: string | null
          android_keystore_password_ciphertext?: string | null
          android_play_service_account_ciphertext?: string | null
          apple_app_store_connect_issuer_id?: string | null
          apple_app_store_connect_key_ciphertext?: string | null
          apple_app_store_connect_key_id?: string | null
          apple_bundle_id?: string | null
          apple_p12_ciphertext?: string | null
          apple_p12_not_after?: string | null
          apple_p12_password_ciphertext?: string | null
          apple_provisioning_profile_ciphertext?: string | null
          apple_provisioning_profile_not_after?: string | null
          apple_team_id?: string | null
          created_at?: string
          id?: string
          project_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      mobile_subscription_jobs: {
        Row: {
          account_binding: string
          caller_tag: string
          created_at: string
          expires_at: string
          id: string
          lease_until: string | null
          manifest: NonNullable<Json>
          preview: NonNullable<Json>
          results: NonNullable<Json>
          run_token: string | null
          status: string
          target_key: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_binding: string
          caller_tag: string
          created_at?: string
          expires_at?: string
          id?: string
          lease_until?: string | null
          manifest: NonNullable<Json>
          preview: NonNullable<Json>
          results?: NonNullable<Json>
          run_token?: string | null
          status?: string
          target_key: string
          updated_at?: string
        }
        Update: {
          account_binding?: string
          caller_tag?: string
          created_at?: string
          expires_at?: string
          id?: string
          lease_until?: string | null
          manifest?: NonNullable<Json>
          preview?: NonNullable<Json>
          results?: NonNullable<Json>
          run_token?: string | null
          status?: string
          target_key?: string
          updated_at?: string
        }
        Relationships: []
      }
      page_views: {
        Row: {
          country: string | null
          created_at: string
          created_day: string | null
          id: number
          path: string
          project_id: string
          referrer: string | null
          user_agent: string | null
          visitor_hash: string | null
        }
        ComputedFields: never
        Insert: {
          country?: string | null
          created_at?: string
          created_day?: never
          id?: number
          path?: string
          project_id: string
          referrer?: string | null
          user_agent?: string | null
          visitor_hash?: string | null
        }
        Update: {
          country?: string | null
          created_at?: string
          created_day?: never
          id?: number
          path?: string
          project_id?: string
          referrer?: string | null
          user_agent?: string | null
          visitor_hash?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "page_views_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      page_views_daily: {
        Row: {
          day: string
          project_id: string
          unique_visitors: number
          views: number
        }
        ComputedFields: never
        Insert: {
          day: string
          project_id: string
          unique_visitors?: number
          views?: number
        }
        Update: {
          day?: string
          project_id?: string
          unique_visitors?: number
          views?: number
        }
        Relationships: [
          {
            foreignKeyName: "page_views_daily_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      paystack_events: {
        Row: {
          id: string
          payload: Json | null
          processed_at: string
          type: string
        }
        ComputedFields: never
        Insert: {
          id: string
          payload?: Json | null
          processed_at?: string
          type: string
        }
        Update: {
          id?: string
          payload?: Json | null
          processed_at?: string
          type?: string
        }
        Relationships: []
      }
      paystack_invoices: {
        Row: {
          amount_minor: number
          created_at: string
          currency_code: string
          description: string | null
          event_payload: NonNullable<Json>
          id: string
          invoice_code: string
          paid_at: string | null
          paystack_reference: string | null
          status: string
          subscription_code: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_minor: number
          created_at?: string
          currency_code: string
          description?: string | null
          event_payload?: NonNullable<Json>
          id?: string
          invoice_code: string
          paid_at?: string | null
          paystack_reference?: string | null
          status: string
          subscription_code: string
          user_id: string
        }
        Update: {
          amount_minor?: number
          created_at?: string
          currency_code?: string
          description?: string | null
          event_payload?: NonNullable<Json>
          id?: string
          invoice_code?: string
          paid_at?: string | null
          paystack_reference?: string | null
          status?: string
          subscription_code?: string
          user_id?: string
        }
        Relationships: []
      }
      paystack_transactions: {
        Row: {
          amount_minor: number
          channel: string | null
          created_at: string
          currency_code: string
          environment: string
          id: string
          item_code: string
          paid_at: string | null
          paystack_reference: string | null
          project_id: string | null
          purpose: string
          reference: string
          status: string
          updated_at: string
          usd_amount_cents: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_minor: number
          channel?: string | null
          created_at?: string
          currency_code: string
          environment?: string
          id?: string
          item_code: string
          paid_at?: string | null
          paystack_reference?: string | null
          project_id?: string | null
          purpose: string
          reference: string
          status?: string
          updated_at?: string
          usd_amount_cents: number
          user_id: string
        }
        Update: {
          amount_minor?: number
          channel?: string | null
          created_at?: string
          currency_code?: string
          environment?: string
          id?: string
          item_code?: string
          paid_at?: string | null
          paystack_reference?: string | null
          project_id?: string | null
          purpose?: string
          reference?: string
          status?: string
          updated_at?: string
          usd_amount_cents?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "paystack_transactions_currency_code_fkey"
            columns: ["currency_code"]
            isOneToOne: false
            referencedRelation: "billing_currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "paystack_transactions_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      pending_secret_requests: {
        Row: {
          conversation_id: string | null
          created_at: string
          fulfilled_at: string | null
          id: string
          instructions: string | null
          link: string | null
          project_id: string
          secret_name: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          conversation_id?: string | null
          created_at?: string
          fulfilled_at?: string | null
          id?: string
          instructions?: string | null
          link?: string | null
          project_id: string
          secret_name: string
          status?: string
          updated_at?: string
        }
        Update: {
          conversation_id?: string | null
          created_at?: string
          fulfilled_at?: string | null
          id?: string
          instructions?: string | null
          link?: string | null
          project_id?: string
          secret_name?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      petal_email_outbound: {
        Row: {
          created_at: string
          error_message: string | null
          id: string
          idempotency_key: string | null
          metadata: NonNullable<Json>
          project_id: string
          recipient_email: string
          resend_message_id: string | null
          status: string
          subject: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          id?: string
          idempotency_key?: string | null
          metadata?: NonNullable<Json>
          project_id: string
          recipient_email: string
          resend_message_id?: string | null
          status?: string
          subject?: string | null
        }
        Update: {
          created_at?: string
          error_message?: string | null
          id?: string
          idempotency_key?: string | null
          metadata?: NonNullable<Json>
          project_id?: string
          recipient_email?: string
          resend_message_id?: string | null
          status?: string
          subject?: string | null
        }
        Relationships: []
      }
      petal_email_subscriptions: {
        Row: {
          api_token_hash: string
          api_token_prefix: string
          created_at: string
          current_period_end: string
          current_period_start: string
          custom_domain: string | null
          custom_domain_verified: boolean
          daily_cap: number
          id: string
          monthly_cap: number
          paystack_reference: string | null
          plan: string
          project_id: string
          reply_to: string | null
          resend_domain_id: string | null
          sender_email: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          api_token_hash: string
          api_token_prefix: string
          created_at?: string
          current_period_end?: string
          current_period_start?: string
          custom_domain?: string | null
          custom_domain_verified?: boolean
          daily_cap?: number
          id?: string
          monthly_cap?: number
          paystack_reference?: string | null
          plan?: string
          project_id: string
          reply_to?: string | null
          resend_domain_id?: string | null
          sender_email?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          api_token_hash?: string
          api_token_prefix?: string
          created_at?: string
          current_period_end?: string
          current_period_start?: string
          custom_domain?: string | null
          custom_domain_verified?: boolean
          daily_cap?: number
          id?: string
          monthly_cap?: number
          paystack_reference?: string | null
          plan?: string
          project_id?: string
          reply_to?: string | null
          resend_domain_id?: string | null
          sender_email?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      petal_email_suppressions: {
        Row: {
          created_at: string
          id: string
          project_id: string
          reason: string
          recipient_email: string
          source_message_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          project_id: string
          reason: string
          recipient_email: string
          source_message_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          project_id?: string
          reason?: string
          recipient_email?: string
          source_message_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "petal_email_suppressions_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      petal_email_usage: {
        Row: {
          created_at: string
          failed_count: number
          id: string
          project_id: string
          sent_count: number
          updated_at: string
          usage_date: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          failed_count?: number
          id?: string
          project_id: string
          sent_count?: number
          updated_at?: string
          usage_date?: string
        }
        Update: {
          created_at?: string
          failed_count?: number
          id?: string
          project_id?: string
          sent_count?: number
          updated_at?: string
          usage_date?: string
        }
        Relationships: []
      }
      petal_plans: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          payload: NonNullable<Json>
          project_id: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string
          id?: string
          payload: NonNullable<Json>
          project_id: string
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          payload?: NonNullable<Json>
          project_id?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      petal_repair_ledger: {
        Row: {
          build_id: string | null
          created_at: string
          detail: string | null
          id: string
          outcome: string
          pass_id: string
          phase: string
          project_id: string | null
          signature: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          build_id?: string | null
          created_at?: string
          detail?: string | null
          id?: string
          outcome: string
          pass_id: string
          phase: string
          project_id?: string | null
          signature: string
          user_id?: string | null
        }
        Update: {
          build_id?: string | null
          created_at?: string
          detail?: string | null
          id?: string
          outcome?: string
          pass_id?: string
          phase?: string
          project_id?: string | null
          signature?: string
          user_id?: string | null
        }
        Relationships: []
      }
      petal_runtime_errors: {
        Row: {
          build_id: string | null
          colno: number | null
          created_at: string
          id: string
          kind: string
          lineno: number | null
          message: string
          page_url: string | null
          project_id: string
          source: string | null
          stack: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          build_id?: string | null
          colno?: number | null
          created_at?: string
          id?: string
          kind: string
          lineno?: number | null
          message: string
          page_url?: string | null
          project_id: string
          source?: string | null
          stack?: string | null
          user_agent?: string | null
        }
        Update: {
          build_id?: string | null
          colno?: number | null
          created_at?: string
          id?: string
          kind?: string
          lineno?: number | null
          message?: string
          page_url?: string | null
          project_id?: string
          source?: string | null
          stack?: string | null
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "petal_runtime_errors_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      petal_self_learning_digests: {
        Row: {
          avg_autofix_count: number | null
          build_success_rate: number | null
          created_at: string
          email_error: string | null
          email_recipients: string[] | null
          email_sent_at: string | null
          followup_was_fix_rate: number | null
          generated_at: string
          id: string
          model_breakdown: NonNullable<Json>
          payload: NonNullable<Json>
          period_date: string
          recommendations: NonNullable<Json>
          timeout_rate: number | null
          top_failure_signatures: NonNullable<Json>
          top_reverted_prompts: NonNullable<Json>
          total_projects: number
          total_turns: number
          total_users: number
          updated_at: string
          verifier_pass_rate: number | null
        }
        ComputedFields: never
        Insert: {
          avg_autofix_count?: number | null
          build_success_rate?: number | null
          created_at?: string
          email_error?: string | null
          email_recipients?: string[] | null
          email_sent_at?: string | null
          followup_was_fix_rate?: number | null
          generated_at?: string
          id?: string
          model_breakdown?: NonNullable<Json>
          payload?: NonNullable<Json>
          period_date: string
          recommendations?: NonNullable<Json>
          timeout_rate?: number | null
          top_failure_signatures?: NonNullable<Json>
          top_reverted_prompts?: NonNullable<Json>
          total_projects?: number
          total_turns?: number
          total_users?: number
          updated_at?: string
          verifier_pass_rate?: number | null
        }
        Update: {
          avg_autofix_count?: number | null
          build_success_rate?: number | null
          created_at?: string
          email_error?: string | null
          email_recipients?: string[] | null
          email_sent_at?: string | null
          followup_was_fix_rate?: number | null
          generated_at?: string
          id?: string
          model_breakdown?: NonNullable<Json>
          payload?: NonNullable<Json>
          period_date?: string
          recommendations?: NonNullable<Json>
          timeout_rate?: number | null
          top_failure_signatures?: NonNullable<Json>
          top_reverted_prompts?: NonNullable<Json>
          total_projects?: number
          total_turns?: number
          total_users?: number
          updated_at?: string
          verifier_pass_rate?: number | null
        }
        Relationships: []
      }
      pipeline_failures: {
        Row: {
          created_at: string
          extra: NonNullable<Json>
          id: string
          model: string | null
          project_id: string | null
          raw_message: string
          signature: string
          stream_tail: string | null
          surface: string
          tool_name: string | null
          url: string | null
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          extra?: NonNullable<Json>
          id?: string
          model?: string | null
          project_id?: string | null
          raw_message: string
          signature: string
          stream_tail?: string | null
          surface: string
          tool_name?: string | null
          url?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          extra?: NonNullable<Json>
          id?: string
          model?: string | null
          project_id?: string | null
          raw_message?: string
          signature?: string
          stream_tail?: string | null
          surface?: string
          tool_name?: string | null
          url?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      pipeline_tier_events: {
        Row: {
          attempt_id: string | null
          created_at: string
          details: NonNullable<Json>
          duration_ms: number
          id: string
          issue_count: number
          message_id: string | null
          model: string | null
          outcome: string
          project_id: string | null
          tier: string
          tier_order: number
          turn_id: string
        }
        ComputedFields: never
        Insert: {
          attempt_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          duration_ms?: number
          id?: string
          issue_count?: number
          message_id?: string | null
          model?: string | null
          outcome: string
          project_id?: string | null
          tier: string
          tier_order: number
          turn_id: string
        }
        Update: {
          attempt_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          duration_ms?: number
          id?: string
          issue_count?: number
          message_id?: string | null
          model?: string | null
          outcome?: string
          project_id?: string | null
          tier?: string
          tier_order?: number
          turn_id?: string
        }
        Relationships: []
      }
      preview_comments: {
        Row: {
          author_name: string | null
          body: string
          created_at: string
          id: string
          page_path: string
          project_id: string
          resolved_at: string | null
          selector: string | null
          share_id: string
          status: string
          viewport_width: number | null
          x_pct: number | null
          y_pct: number | null
        }
        ComputedFields: never
        Insert: {
          author_name?: string | null
          body: string
          created_at?: string
          id?: string
          page_path?: string
          project_id: string
          resolved_at?: string | null
          selector?: string | null
          share_id: string
          status?: string
          viewport_width?: number | null
          x_pct?: number | null
          y_pct?: number | null
        }
        Update: {
          author_name?: string | null
          body?: string
          created_at?: string
          id?: string
          page_path?: string
          project_id?: string
          resolved_at?: string | null
          selector?: string | null
          share_id?: string
          status?: string
          viewport_width?: number | null
          x_pct?: number | null
          y_pct?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "preview_comments_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "preview_comments_share_id_fkey"
            columns: ["share_id"]
            isOneToOne: false
            referencedRelation: "preview_shares"
            referencedColumns: ["id"]
          },
        ]
      }
      preview_shares: {
        Row: {
          allow_comments: boolean
          created_at: string
          created_by: string
          expires_at: string | null
          id: string
          project_id: string
          revoked_at: string | null
          token: string
        }
        ComputedFields: never
        Insert: {
          allow_comments?: boolean
          created_at?: string
          created_by: string
          expires_at?: string | null
          id?: string
          project_id: string
          revoked_at?: string | null
          token: string
        }
        Update: {
          allow_comments?: boolean
          created_at?: string
          created_by?: string
          expires_at?: string | null
          id?: string
          project_id?: string
          revoked_at?: string | null
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "preview_shares_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string | null
          economy_mode: boolean | null
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          economy_mode?: boolean | null
          id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          economy_mode?: boolean | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      project_backend_migrations: {
        Row: {
          applied_at: string
          applied_status: string
          content_hash: string
          error_message: string | null
          id: string
          migration_path: string
          project_id: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string
          applied_status: string
          content_hash: string
          error_message?: string | null
          id?: string
          migration_path: string
          project_id: string
        }
        Update: {
          applied_at?: string
          applied_status?: string
          content_hash?: string
          error_message?: string | null
          id?: string
          migration_path?: string
          project_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_backend_migrations_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_backend_secrets: {
        Row: {
          project_id: string
          service_role_key: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          project_id: string
          service_role_key?: string | null
          updated_at?: string
        }
        Update: {
          project_id?: string
          service_role_key?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_backend_secrets_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: true
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_backends: {
        Row: {
          anon_key: string
          created_at: string
          delete_warned_at: string | null
          error_message: string | null
          health_checked_at: string | null
          id: string
          last_active_at: string | null
          pause_reason: string | null
          paused_at: string | null
          project_id: string
          provider: string
          provisioning_started_at: string | null
          status: string
          supabase_project_ref: string | null
          supabase_url: string
        }
        ComputedFields: never
        Insert: {
          anon_key: string
          created_at?: string
          delete_warned_at?: string | null
          error_message?: string | null
          health_checked_at?: string | null
          id?: string
          last_active_at?: string | null
          pause_reason?: string | null
          paused_at?: string | null
          project_id: string
          provider?: string
          provisioning_started_at?: string | null
          status?: string
          supabase_project_ref?: string | null
          supabase_url: string
        }
        Update: {
          anon_key?: string
          created_at?: string
          delete_warned_at?: string | null
          error_message?: string | null
          health_checked_at?: string | null
          id?: string
          last_active_at?: string | null
          pause_reason?: string | null
          paused_at?: string | null
          project_id?: string
          provider?: string
          provisioning_started_at?: string | null
          status?: string
          supabase_project_ref?: string | null
          supabase_url?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_backends_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: true
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_badge_removals: {
        Row: {
          created_at: string
          credits: number
          ledger_id: string | null
          project_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          credits: number
          ledger_id?: string | null
          project_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          credits?: number
          ledger_id?: string | null
          project_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_badge_removals_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: true
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_blueprints: {
        Row: {
          backend: string | null
          blueprint: NonNullable<Json>
          created_at: string
          design_language: string | null
          files: string[]
          id: string
          navigation: string[]
          project_id: string
          project_type: string
          sections: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          backend?: string | null
          blueprint?: NonNullable<Json>
          created_at?: string
          design_language?: string | null
          files?: string[]
          id?: string
          navigation?: string[]
          project_id: string
          project_type?: string
          sections?: string[]
          updated_at?: string
        }
        Update: {
          backend?: string | null
          blueprint?: NonNullable<Json>
          created_at?: string
          design_language?: string | null
          files?: string[]
          id?: string
          navigation?: string[]
          project_id?: string
          project_type?: string
          sections?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_blueprints_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: true
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_builds: {
        Row: {
          attribution: string | null
          browser_ms: number | null
          build_attempt: number | null
          builder_job_id: string | null
          compile_ms: number | null
          created_at: string
          deploy_ms: number | null
          deployed: boolean | null
          dist_path: string | null
          error_message: string | null
          failure_class: string | null
          id: string
          install_ms: number | null
          last_progress_at: string | null
          last_retry_at: string | null
          operation_id: string | null
          progress_label: string | null
          project_id: string
          project_revision: number | null
          ready_at: string | null
          retry_count: number
          stale_reason: string | null
          status: string
          turn_id: string | null
          verification: Json | null
        }
        ComputedFields: never
        Insert: {
          attribution?: string | null
          browser_ms?: number | null
          build_attempt?: number | null
          builder_job_id?: string | null
          compile_ms?: number | null
          created_at?: string
          deploy_ms?: number | null
          deployed?: boolean | null
          dist_path?: string | null
          error_message?: string | null
          failure_class?: string | null
          id?: string
          install_ms?: number | null
          last_progress_at?: string | null
          last_retry_at?: string | null
          operation_id?: string | null
          progress_label?: string | null
          project_id: string
          project_revision?: number | null
          ready_at?: string | null
          retry_count?: number
          stale_reason?: string | null
          status?: string
          turn_id?: string | null
          verification?: Json | null
        }
        Update: {
          attribution?: string | null
          browser_ms?: number | null
          build_attempt?: number | null
          builder_job_id?: string | null
          compile_ms?: number | null
          created_at?: string
          deploy_ms?: number | null
          deployed?: boolean | null
          dist_path?: string | null
          error_message?: string | null
          failure_class?: string | null
          id?: string
          install_ms?: number | null
          last_progress_at?: string | null
          last_retry_at?: string | null
          operation_id?: string | null
          progress_label?: string | null
          project_id?: string
          project_revision?: number | null
          ready_at?: string | null
          retry_count?: number
          stale_reason?: string | null
          status?: string
          turn_id?: string | null
          verification?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "project_builds_operation_id_fkey"
            columns: ["operation_id"]
            isOneToOne: false
            referencedRelation: "economic_operations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_builds_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_compute: {
        Row: {
          awake_since: string | null
          billed_through: string | null
          created_at: string
          environment_id: string | null
          error_message: string | null
          id: string
          last_active_at: string | null
          metadata: NonNullable<Json>
          owner_id: string
          project_id: string
          provider: string
          region: string | null
          service_id: string | null
          service_url: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          awake_since?: string | null
          billed_through?: string | null
          created_at?: string
          environment_id?: string | null
          error_message?: string | null
          id?: string
          last_active_at?: string | null
          metadata?: NonNullable<Json>
          owner_id: string
          project_id: string
          provider?: string
          region?: string | null
          service_id?: string | null
          service_url?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          awake_since?: string | null
          billed_through?: string | null
          created_at?: string
          environment_id?: string | null
          error_message?: string | null
          id?: string
          last_active_at?: string | null
          metadata?: NonNullable<Json>
          owner_id?: string
          project_id?: string
          provider?: string
          region?: string | null
          service_id?: string | null
          service_url?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_compute_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: true
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_domains: {
        Row: {
          created_at: string
          error_message: string | null
          hostname: string
          id: string
          is_primary: boolean
          last_checked_at: string | null
          project_id: string
          provider_hostname_id: string | null
          ssl_status: string | null
          status: string
          updated_at: string
          verification_records: NonNullable<Json>
          verification_txt_name: string
          verification_txt_value: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          hostname: string
          id?: string
          is_primary?: boolean
          last_checked_at?: string | null
          project_id: string
          provider_hostname_id?: string | null
          ssl_status?: string | null
          status?: string
          updated_at?: string
          verification_records?: NonNullable<Json>
          verification_txt_name: string
          verification_txt_value: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          hostname?: string
          id?: string
          is_primary?: boolean
          last_checked_at?: string | null
          project_id?: string
          provider_hostname_id?: string | null
          ssl_status?: string | null
          status?: string
          updated_at?: string
          verification_records?: NonNullable<Json>
          verification_txt_name?: string
          verification_txt_value?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_domains_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_edit_history: {
        Row: {
          audit: NonNullable<Json>
          build_id: string | null
          change_set: NonNullable<Json>
          changed_paths: NonNullable<Json>
          complete: boolean
          created_at: string
          focus: Json | null
          id: string
          preserve: NonNullable<Json>
          project_id: string
          revert_to: Json | null
          turn_id: string | null
          updated_at: string
          user_request: string
        }
        ComputedFields: never
        Insert: {
          audit?: NonNullable<Json>
          build_id?: string | null
          change_set?: NonNullable<Json>
          changed_paths?: NonNullable<Json>
          complete?: boolean
          created_at?: string
          focus?: Json | null
          id?: string
          preserve?: NonNullable<Json>
          project_id: string
          revert_to?: Json | null
          turn_id?: string | null
          updated_at?: string
          user_request?: string
        }
        Update: {
          audit?: NonNullable<Json>
          build_id?: string | null
          change_set?: NonNullable<Json>
          changed_paths?: NonNullable<Json>
          complete?: boolean
          created_at?: string
          focus?: Json | null
          id?: string
          preserve?: NonNullable<Json>
          project_id?: string
          revert_to?: Json | null
          turn_id?: string | null
          updated_at?: string
          user_request?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_edit_history_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_embeds: {
        Row: {
          allowed_origin: string
          created_at: string
          created_by_key: string | null
          expires_at: string
          id: string
          project_id: string
        }
        ComputedFields: never
        Insert: {
          allowed_origin: string
          created_at?: string
          created_by_key?: string | null
          expires_at: string
          id: string
          project_id: string
        }
        Update: {
          allowed_origin?: string
          created_at?: string
          created_by_key?: string | null
          expires_at?: string
          id?: string
          project_id?: string
        }
        Relationships: []
      }
      project_files: {
        Row: {
          content: string
          id: string
          path: string
          project_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          content?: string
          id?: string
          path: string
          project_id: string
          updated_at?: string
        }
        Update: {
          content?: string
          id?: string
          path?: string
          project_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_files_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_git_links: {
        Row: {
          access_token: string
          auto_sync: boolean
          branch: string
          created_at: string
          id: string
          last_commit_sha: string | null
          last_error: string | null
          last_synced_at: string | null
          project_id: string
          provider: string
          repo_full_name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_token: string
          auto_sync?: boolean
          branch?: string
          created_at?: string
          id?: string
          last_commit_sha?: string | null
          last_error?: string | null
          last_synced_at?: string | null
          project_id: string
          provider?: string
          repo_full_name: string
          updated_at?: string
        }
        Update: {
          access_token?: string
          auto_sync?: boolean
          branch?: string
          created_at?: string
          id?: string
          last_commit_sha?: string | null
          last_error?: string | null
          last_synced_at?: string | null
          project_id?: string
          provider?: string
          repo_full_name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_git_links_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: true
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_integration_secrets: {
        Row: {
          ciphertext: string
          created_at: string
          field_id: string
          id: string
          project_integration_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ciphertext: string
          created_at?: string
          field_id: string
          id?: string
          project_integration_id: string
          updated_at?: string
        }
        Update: {
          ciphertext?: string
          created_at?: string
          field_id?: string
          id?: string
          project_integration_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_integration_secrets_project_integration_id_fkey"
            columns: ["project_integration_id"]
            isOneToOne: false
            referencedRelation: "project_integrations"
            referencedColumns: ["id"]
          },
        ]
      }
      project_integrations: {
        Row: {
          file_manifest: NonNullable<Json>
          id: string
          installed_at: string
          integration_code: string
          options: NonNullable<Json>
          project_id: string
          updated_at: string
          version: string
        }
        ComputedFields: never
        Insert: {
          file_manifest?: NonNullable<Json>
          id?: string
          installed_at?: string
          integration_code: string
          options?: NonNullable<Json>
          project_id: string
          updated_at?: string
          version?: string
        }
        Update: {
          file_manifest?: NonNullable<Json>
          id?: string
          installed_at?: string
          integration_code?: string
          options?: NonNullable<Json>
          project_id?: string
          updated_at?: string
          version?: string
        }
        Relationships: []
      }
      project_intelligence: {
        Row: {
          context: NonNullable<Json>
          created_at: string
          project_id: string
          revision: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          context?: NonNullable<Json>
          created_at?: string
          project_id: string
          revision?: number
          updated_at?: string
        }
        Update: {
          context?: NonNullable<Json>
          created_at?: string
          project_id?: string
          revision?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_intelligence_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: true
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_intelligence_history: {
        Row: {
          context: NonNullable<Json>
          created_at: string
          id: string
          project_id: string
          revision: number
          summary: string | null
          turn_id: string | null
        }
        ComputedFields: never
        Insert: {
          context: NonNullable<Json>
          created_at?: string
          id?: string
          project_id: string
          revision: number
          summary?: string | null
          turn_id?: string | null
        }
        Update: {
          context?: NonNullable<Json>
          created_at?: string
          id?: string
          project_id?: string
          revision?: number
          summary?: string | null
          turn_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "project_intelligence_history_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_memory: {
        Row: {
          created_at: string
          id: string
          key: string
          project_id: string
          updated_at: string
          value: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          key: string
          project_id: string
          updated_at?: string
          value: string
        }
        Update: {
          created_at?: string
          id?: string
          key?: string
          project_id?: string
          updated_at?: string
          value?: string
        }
        Relationships: []
      }
      project_pictures: {
        Row: {
          created_at: string
          id: string
          label: string
          project_id: string
          storage_path: string | null
          tags: string[]
          url: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          label?: string
          project_id: string
          storage_path?: string | null
          tags?: string[]
          url: string
        }
        Update: {
          created_at?: string
          id?: string
          label?: string
          project_id?: string
          storage_path?: string | null
          tags?: string[]
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_pictures_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_secrets: {
        Row: {
          ciphertext: string
          created_at: string
          id: string
          name: string
          project_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ciphertext: string
          created_at?: string
          id?: string
          name: string
          project_id: string
          updated_at?: string
        }
        Update: {
          ciphertext?: string
          created_at?: string
          id?: string
          name?: string
          project_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      project_test_cases: {
        Row: {
          actual: string | null
          attempt: number
          case_key: string
          category: string
          console_errors: NonNullable<Json>
          created_at: string
          duration_ms: number | null
          evidence: NonNullable<Json>
          expected: string | null
          failed_requests: NonNullable<Json>
          id: string
          page_errors: NonNullable<Json>
          priority: string
          project_id: string
          reason: string | null
          run_id: string
          status: string
          title: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          actual?: string | null
          attempt?: number
          case_key: string
          category?: string
          console_errors?: NonNullable<Json>
          created_at?: string
          duration_ms?: number | null
          evidence?: NonNullable<Json>
          expected?: string | null
          failed_requests?: NonNullable<Json>
          id?: string
          page_errors?: NonNullable<Json>
          priority?: string
          project_id: string
          reason?: string | null
          run_id: string
          status?: string
          title: string
          url?: string | null
        }
        Update: {
          actual?: string | null
          attempt?: number
          case_key?: string
          category?: string
          console_errors?: NonNullable<Json>
          created_at?: string
          duration_ms?: number | null
          evidence?: NonNullable<Json>
          expected?: string | null
          failed_requests?: NonNullable<Json>
          id?: string
          page_errors?: NonNullable<Json>
          priority?: string
          project_id?: string
          reason?: string | null
          run_id?: string
          status?: string
          title?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "project_test_cases_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_test_cases_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "project_test_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      project_test_runs: {
        Row: {
          base_url: string | null
          blocked_reason: string | null
          budget: string
          build_id: string | null
          created_at: string
          finished_at: string | null
          id: string
          project_id: string
          started_at: string
          status: string
          totals: NonNullable<Json>
          turn_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          base_url?: string | null
          blocked_reason?: string | null
          budget?: string
          build_id?: string | null
          created_at?: string
          finished_at?: string | null
          id?: string
          project_id: string
          started_at?: string
          status?: string
          totals?: NonNullable<Json>
          turn_id?: string | null
          updated_at?: string
        }
        Update: {
          base_url?: string | null
          blocked_reason?: string | null
          budget?: string
          build_id?: string | null
          created_at?: string
          finished_at?: string | null
          id?: string
          project_id?: string
          started_at?: string
          status?: string
          totals?: NonNullable<Json>
          turn_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_test_runs_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_thumbnails: {
        Row: {
          build_id: string | null
          captured_at: string
          created_at: string
          height: number | null
          project_id: string
          storage_path: string | null
          updated_at: string
          url: string
          width: number | null
        }
        ComputedFields: never
        Insert: {
          build_id?: string | null
          captured_at?: string
          created_at?: string
          height?: number | null
          project_id: string
          storage_path?: string | null
          updated_at?: string
          url: string
          width?: number | null
        }
        Update: {
          build_id?: string | null
          captured_at?: string
          created_at?: string
          height?: number | null
          project_id?: string
          storage_path?: string | null
          updated_at?: string
          url?: string
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "project_thumbnails_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: true
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_turn_completion: {
        Row: {
          accepted: boolean
          attempts: number
          created_at: string
          defect_fingerprint: string | null
          evidence: NonNullable<Json>
          id: string
          last_build_id: string | null
          max_attempts: number
          outstanding_defects: NonNullable<Json>
          project_id: string
          readiness: NonNullable<Json>
          resume_after: string | null
          stage: string
          terminal_reason: string | null
          turn_id: string
          updated_at: string
          user_id: string
          verdict: string | null
        }
        ComputedFields: never
        Insert: {
          accepted?: boolean
          attempts?: number
          created_at?: string
          defect_fingerprint?: string | null
          evidence?: NonNullable<Json>
          id?: string
          last_build_id?: string | null
          max_attempts?: number
          outstanding_defects?: NonNullable<Json>
          project_id: string
          readiness?: NonNullable<Json>
          resume_after?: string | null
          stage?: string
          terminal_reason?: string | null
          turn_id: string
          updated_at?: string
          user_id: string
          verdict?: string | null
        }
        Update: {
          accepted?: boolean
          attempts?: number
          created_at?: string
          defect_fingerprint?: string | null
          evidence?: NonNullable<Json>
          id?: string
          last_build_id?: string | null
          max_attempts?: number
          outstanding_defects?: NonNullable<Json>
          project_id?: string
          readiness?: NonNullable<Json>
          resume_after?: string | null
          stage?: string
          terminal_reason?: string | null
          turn_id?: string
          updated_at?: string
          user_id?: string
          verdict?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "project_turn_completion_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_upgrade_events: {
        Row: {
          created_at: string
          detail: string | null
          id: string
          project_id: string
          reason: string
          rows_count: number | null
          status: string
          users_count: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: string | null
          id?: string
          project_id: string
          reason: string
          rows_count?: number | null
          status: string
          users_count?: number | null
        }
        Update: {
          created_at?: string
          detail?: string | null
          id?: string
          project_id?: string
          reason?: string
          rows_count?: number | null
          status?: string
          users_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "project_upgrade_events_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_versions: {
        Row: {
          created_at: string
          files: NonNullable<Json>
          id: string
          label: string | null
          origin: string
          project_id: string
          summary: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          files: NonNullable<Json>
          id?: string
          label?: string | null
          origin?: string
          project_id: string
          summary?: string | null
        }
        Update: {
          created_at?: string
          files?: NonNullable<Json>
          id?: string
          label?: string | null
          origin?: string
          project_id?: string
          summary?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "project_versions_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      projects: {
        Row: {
          auto_upgrade_notified_at: string | null
          auto_upgrade_opt_out: boolean
          backend_type: string
          cloud_tier_intent: string
          created_at: string
          custard_widget_tag: string | null
          custom_instructions: string | null
          external_user_id: string | null
          hide_petal_badge: boolean
          id: string
          is_featured: boolean
          is_public: boolean
          is_starred: boolean
          latest_build_id: string | null
          owner_id: string
          partner_paused: boolean
          primary_domain_id: string | null
          published_at: string | null
          published_build_id: string | null
          published_visibility: string
          remix_count: number
          remixed_from_id: string | null
          revision: number
          runtime_grace_until: string | null
          runtime_paused: boolean
          site_description: string | null
          site_icon_url: string | null
          site_og_image_url: string | null
          site_title: string | null
          slug: string
          spend_cap_cents: number | null
          subdomain: string | null
          summary: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auto_upgrade_notified_at?: string | null
          auto_upgrade_opt_out?: boolean
          backend_type?: string
          cloud_tier_intent?: string
          created_at?: string
          custard_widget_tag?: string | null
          custom_instructions?: string | null
          external_user_id?: string | null
          hide_petal_badge?: boolean
          id?: string
          is_featured?: boolean
          is_public?: boolean
          is_starred?: boolean
          latest_build_id?: string | null
          owner_id: string
          partner_paused?: boolean
          primary_domain_id?: string | null
          published_at?: string | null
          published_build_id?: string | null
          published_visibility?: string
          remix_count?: number
          remixed_from_id?: string | null
          revision?: number
          runtime_grace_until?: string | null
          runtime_paused?: boolean
          site_description?: string | null
          site_icon_url?: string | null
          site_og_image_url?: string | null
          site_title?: string | null
          slug: string
          spend_cap_cents?: number | null
          subdomain?: string | null
          summary?: string | null
          title?: string
          updated_at?: string
        }
        Update: {
          auto_upgrade_notified_at?: string | null
          auto_upgrade_opt_out?: boolean
          backend_type?: string
          cloud_tier_intent?: string
          created_at?: string
          custard_widget_tag?: string | null
          custom_instructions?: string | null
          external_user_id?: string | null
          hide_petal_badge?: boolean
          id?: string
          is_featured?: boolean
          is_public?: boolean
          is_starred?: boolean
          latest_build_id?: string | null
          owner_id?: string
          partner_paused?: boolean
          primary_domain_id?: string | null
          published_at?: string | null
          published_build_id?: string | null
          published_visibility?: string
          remix_count?: number
          remixed_from_id?: string | null
          revision?: number
          runtime_grace_until?: string | null
          runtime_paused?: boolean
          site_description?: string | null
          site_icon_url?: string | null
          site_og_image_url?: string | null
          site_title?: string | null
          slug?: string
          spend_cap_cents?: number | null
          subdomain?: string | null
          summary?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "projects_latest_build_id_fkey"
            columns: ["latest_build_id"]
            isOneToOne: false
            referencedRelation: "project_builds"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_primary_domain_id_fkey"
            columns: ["primary_domain_id"]
            isOneToOne: false
            referencedRelation: "project_domains"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_remixed_from_id_fkey"
            columns: ["remixed_from_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      purchased_domains: {
        Row: {
          auto_renew: boolean
          cf_registration_id: string | null
          cf_registration_resource_link: string | null
          cf_state: string | null
          charged_cents: number
          charged_minor: number
          connected_domain_id: string | null
          created_at: string
          currency_code: string
          error_message: string | null
          expires_at: string | null
          hostname: string
          id: string
          last_polled_at: string | null
          last_renewed_at: string | null
          paystack_reference: string | null
          project_id: string
          registered_at: string | null
          renewal_error: string | null
          renewal_status: string | null
          status: string
          term_years: number
          tier: string | null
          updated_at: string
          user_id: string
          wholesale_cost_cents: number
        }
        ComputedFields: never
        Insert: {
          auto_renew?: boolean
          cf_registration_id?: string | null
          cf_registration_resource_link?: string | null
          cf_state?: string | null
          charged_cents: number
          charged_minor: number
          connected_domain_id?: string | null
          created_at?: string
          currency_code: string
          error_message?: string | null
          expires_at?: string | null
          hostname: string
          id?: string
          last_polled_at?: string | null
          last_renewed_at?: string | null
          paystack_reference?: string | null
          project_id: string
          registered_at?: string | null
          renewal_error?: string | null
          renewal_status?: string | null
          status?: string
          term_years?: number
          tier?: string | null
          updated_at?: string
          user_id: string
          wholesale_cost_cents: number
        }
        Update: {
          auto_renew?: boolean
          cf_registration_id?: string | null
          cf_registration_resource_link?: string | null
          cf_state?: string | null
          charged_cents?: number
          charged_minor?: number
          connected_domain_id?: string | null
          created_at?: string
          currency_code?: string
          error_message?: string | null
          expires_at?: string | null
          hostname?: string
          id?: string
          last_polled_at?: string | null
          last_renewed_at?: string | null
          paystack_reference?: string | null
          project_id?: string
          registered_at?: string | null
          renewal_error?: string | null
          renewal_status?: string | null
          status?: string
          term_years?: number
          tier?: string | null
          updated_at?: string
          user_id?: string
          wholesale_cost_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "purchased_domains_connected_domain_id_fkey"
            columns: ["connected_domain_id"]
            isOneToOne: false
            referencedRelation: "project_domains"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchased_domains_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      quarter_agreements: {
        Row: {
          body: NonNullable<Json>
          body_hash: string
          created_at: string
          id: string
          ip: string | null
          number: string
          partner_id: string
          party: NonNullable<Json>
          quarter_signer: NonNullable<Json>
          signature: NonNullable<Json>
          signed_at: string
          signed_by: string
          signer_email: string | null
          user_agent: string | null
          version: string
        }
        ComputedFields: never
        Insert: {
          body: NonNullable<Json>
          body_hash: string
          created_at?: string
          id?: string
          ip?: string | null
          number: string
          partner_id: string
          party: NonNullable<Json>
          quarter_signer: NonNullable<Json>
          signature: NonNullable<Json>
          signed_at?: string
          signed_by: string
          signer_email?: string | null
          user_agent?: string | null
          version: string
        }
        Update: {
          body?: NonNullable<Json>
          body_hash?: string
          created_at?: string
          id?: string
          ip?: string | null
          number?: string
          partner_id?: string
          party?: NonNullable<Json>
          quarter_signer?: NonNullable<Json>
          signature?: NonNullable<Json>
          signed_at?: string
          signed_by?: string
          signer_email?: string | null
          user_agent?: string | null
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "quarter_agreements_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: true
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      quarter_app_builds: {
        Row: {
          app_url: string
          bundle_id: string
          created_at: string
          download_expires_at: string | null
          download_url: string | null
          failure: string | null
          finished_at: string | null
          id: string
          kind: string
          marked: boolean
          partner_id: string
          platform: string
          runner_id: string | null
          started_by: string | null
          status: string
          updated_at: string
          version_code: number | null
        }
        ComputedFields: never
        Insert: {
          app_url: string
          bundle_id: string
          created_at?: string
          download_expires_at?: string | null
          download_url?: string | null
          failure?: string | null
          finished_at?: string | null
          id?: string
          kind: string
          marked: boolean
          partner_id: string
          platform?: string
          runner_id?: string | null
          started_by?: string | null
          status?: string
          updated_at?: string
          version_code?: number | null
        }
        Update: {
          app_url?: string
          bundle_id?: string
          created_at?: string
          download_expires_at?: string | null
          download_url?: string | null
          failure?: string | null
          finished_at?: string | null
          id?: string
          kind?: string
          marked?: boolean
          partner_id?: string
          platform?: string
          runner_id?: string | null
          started_by?: string | null
          status?: string
          updated_at?: string
          version_code?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "quarter_app_builds_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      quarter_app_keys: {
        Row: {
          bundle_id: string
          created_at: string
          fingerprint: string
          partner_id: string
          sealed: string
        }
        ComputedFields: never
        Insert: {
          bundle_id: string
          created_at?: string
          fingerprint: string
          partner_id: string
          sealed: string
        }
        Update: {
          bundle_id?: string
          created_at?: string
          fingerprint?: string
          partner_id?: string
          sealed?: string
        }
        Relationships: [
          {
            foreignKeyName: "quarter_app_keys_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: true
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      quarter_application_documents: {
        Row: {
          created_at: string
          id: string
          kind: string
          mime: string
          name: string
          partner_id: string
          path: string
          size: number
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          mime: string
          name: string
          partner_id: string
          path: string
          size: number
          uploaded_by?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          mime?: string
          name?: string
          partner_id?: string
          path?: string
          size?: number
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quarter_application_documents_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      quarter_applications: {
        Row: {
          answers: NonNullable<Json>
          created_at: string
          decided_at: string | null
          decided_by: string | null
          id: string
          note: string | null
          partner_id: string
          share: number | null
          status: string
          submitted_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          answers?: NonNullable<Json>
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          note?: string | null
          partner_id: string
          share?: number | null
          status?: string
          submitted_at?: string | null
          updated_at?: string
        }
        Update: {
          answers?: NonNullable<Json>
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          note?: string | null
          partner_id?: string
          share?: number | null
          status?: string
          submitted_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quarter_applications_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: true
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      quarter_ask_usage: {
        Row: {
          bucket: string
          count: number
          day: string
        }
        ComputedFields: never
        Insert: {
          bucket: string
          count?: number
          day: string
        }
        Update: {
          bucket?: string
          count?: number
          day?: string
        }
        Relationships: []
      }
      quarter_custard_notices: {
        Row: {
          balance_cents: number | null
          covered_cents: number | null
          currency: string | null
          dedupe_key: string
          event: string
          id: string
          level: string | null
          partner_id: string | null
          received_at: string
          threshold_cents: number | null
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          balance_cents?: number | null
          covered_cents?: number | null
          currency?: string | null
          dedupe_key: string
          event: string
          id?: string
          level?: string | null
          partner_id?: string | null
          received_at?: string
          threshold_cents?: number | null
          workspace_id?: string | null
        }
        Update: {
          balance_cents?: number | null
          covered_cents?: number | null
          currency?: string | null
          dedupe_key?: string
          event?: string
          id?: string
          level?: string | null
          partner_id?: string | null
          received_at?: string
          threshold_cents?: number | null
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quarter_custard_notices_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      quarter_domain_orders: {
        Row: {
          app_dns_at: string | null
          claimed_at: string | null
          created_at: string
          dns_at: string | null
          expires_at: string | null
          hostname: string
          id: string
          invoice_id: string | null
          partner_id: string
          price_usd: number | null
          problem: string | null
          registrar_ref: string | null
          state: string
          told_at: string | null
          tries: number
          updated_at: string
          way: string
          wholesale_cents: number | null
          years: number
        }
        ComputedFields: never
        Insert: {
          app_dns_at?: string | null
          claimed_at?: string | null
          created_at?: string
          dns_at?: string | null
          expires_at?: string | null
          hostname: string
          id?: string
          invoice_id?: string | null
          partner_id: string
          price_usd?: number | null
          problem?: string | null
          registrar_ref?: string | null
          state?: string
          told_at?: string | null
          tries?: number
          updated_at?: string
          way: string
          wholesale_cents?: number | null
          years?: number
        }
        Update: {
          app_dns_at?: string | null
          claimed_at?: string | null
          created_at?: string
          dns_at?: string | null
          expires_at?: string | null
          hostname?: string
          id?: string
          invoice_id?: string | null
          partner_id?: string
          price_usd?: number | null
          problem?: string | null
          registrar_ref?: string | null
          state?: string
          told_at?: string | null
          tries?: number
          updated_at?: string
          way?: string
          wholesale_cents?: number | null
          years?: number
        }
        Relationships: [
          {
            foreignKeyName: "quarter_domain_orders_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "quarter_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quarter_domain_orders_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      quarter_email_campaigns: {
        Row: {
          accepted_count: number
          body_text: string
          completed_at: string | null
          created_at: string
          created_by: string
          failed_count: number
          id: string
          link_label: string | null
          link_url: string | null
          recipient_count: number
          status: string
          subject: string
          suppressed_count: number
        }
        ComputedFields: never
        Insert: {
          accepted_count?: number
          body_text: string
          completed_at?: string | null
          created_at?: string
          created_by: string
          failed_count?: number
          id?: string
          link_label?: string | null
          link_url?: string | null
          recipient_count?: number
          status?: string
          subject: string
          suppressed_count?: number
        }
        Update: {
          accepted_count?: number
          body_text?: string
          completed_at?: string | null
          created_at?: string
          created_by?: string
          failed_count?: number
          id?: string
          link_label?: string | null
          link_url?: string | null
          recipient_count?: number
          status?: string
          subject?: string
          suppressed_count?: number
        }
        Relationships: []
      }
      quarter_email_messages: {
        Row: {
          asked_by: string | null
          campaign_id: string | null
          created_at: string
          error_message: string | null
          id: string
          kind: string
          partner_id: string | null
          provider_id: string | null
          recipient: string
          reference: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asked_by?: string | null
          campaign_id?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          kind: string
          partner_id?: string | null
          provider_id?: string | null
          recipient: string
          reference: string
          status: string
          updated_at?: string
        }
        Update: {
          asked_by?: string | null
          campaign_id?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          kind?: string
          partner_id?: string | null
          provider_id?: string | null
          recipient?: string
          reference?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quarter_email_messages_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "quarter_email_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quarter_email_messages_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      quarter_email_suppressions: {
        Row: {
          created_at: string
          email: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          reason: string
        }
        Update: {
          created_at?: string
          email?: string
          reason?: string
        }
        Relationships: []
      }
      quarter_float_alert_state: {
        Row: {
          dip: number
          low: boolean
          partner_id: string
          threshold: number
        }
        ComputedFields: never
        Insert: {
          dip?: number
          low?: boolean
          partner_id: string
          threshold?: number
        }
        Update: {
          dip?: number
          low?: boolean
          partner_id?: string
          threshold?: number
        }
        Relationships: [
          {
            foreignKeyName: "quarter_float_alert_state_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: true
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      quarter_float_notices: {
        Row: {
          attempts: number
          created_at: string
          facts: NonNullable<Json>
          id: string
          kind: string
          next_at: string
          partner_id: string
          reference: string
          status: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          facts: NonNullable<Json>
          id?: string
          kind: string
          next_at?: string
          partner_id: string
          reference: string
          status?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          facts?: NonNullable<Json>
          id?: string
          kind?: string
          next_at?: string
          partner_id?: string
          reference?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "quarter_float_notices_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      quarter_invoices: {
        Row: {
          amount_usd: number
          billed_to: NonNullable<Json>
          created_at: string
          description: string
          id: string
          issued_at: string
          kind: string
          number: string
          paid_at: string | null
          partner_id: string
          ref: string
          scope: string[] | null
          status: string
          went_live: boolean
        }
        ComputedFields: never
        Insert: {
          amount_usd: number
          billed_to?: NonNullable<Json>
          created_at?: string
          description: string
          id?: string
          issued_at?: string
          kind?: string
          number: string
          paid_at?: string | null
          partner_id: string
          ref: string
          scope?: string[] | null
          status?: string
          went_live?: boolean
        }
        Update: {
          amount_usd?: number
          billed_to?: NonNullable<Json>
          created_at?: string
          description?: string
          id?: string
          issued_at?: string
          kind?: string
          number?: string
          paid_at?: string | null
          partner_id?: string
          ref?: string
          scope?: string[] | null
          status?: string
          went_live?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "quarter_invoices_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      quarter_owner_actions: {
        Row: {
          action: string
          actor_user_id: string
          created_at: string
          customer_id: string | null
          detail: NonNullable<Json>
          id: string
          partner_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_user_id: string
          created_at?: string
          customer_id?: string | null
          detail?: NonNullable<Json>
          id?: string
          partner_id?: string | null
        }
        Update: {
          action?: string
          actor_user_id?: string
          created_at?: string
          customer_id?: string | null
          detail?: NonNullable<Json>
          id?: string
          partner_id?: string | null
        }
        Relationships: []
      }
      quarter_owner_signature: {
        Row: {
          id: boolean
          saved_at: string
          saved_by: string
          signature: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          saved_at?: string
          saved_by: string
          signature: NonNullable<Json>
        }
        Update: {
          id?: boolean
          saved_at?: string
          saved_by?: string
          signature?: NonNullable<Json>
        }
        Relationships: []
      }
      quarter_product_changes: {
        Row: {
          asked_by: string | null
          attempts: number
          before_files: Json | null
          brief: string
          build_id: string | null
          created_at: string
          credits: number | null
          findings: Json | null
          finished_at: string | null
          from_build_id: string
          from_url: string
          id: string
          note: string | null
          partner_id: string
          product_id: string
          project_id: string
          state: string
          to_url: string | null
          turn_id: string | null
          updated_at: string
          words: string
          work_before: number
        }
        ComputedFields: never
        Insert: {
          asked_by?: string | null
          attempts?: number
          before_files?: Json | null
          brief: string
          build_id?: string | null
          created_at?: string
          credits?: number | null
          findings?: Json | null
          finished_at?: string | null
          from_build_id: string
          from_url: string
          id?: string
          note?: string | null
          partner_id: string
          product_id: string
          project_id: string
          state?: string
          to_url?: string | null
          turn_id?: string | null
          updated_at?: string
          words: string
          work_before?: number
        }
        Update: {
          asked_by?: string | null
          attempts?: number
          before_files?: Json | null
          brief?: string
          build_id?: string | null
          created_at?: string
          credits?: number | null
          findings?: Json | null
          finished_at?: string | null
          from_build_id?: string
          from_url?: string
          id?: string
          note?: string | null
          partner_id?: string
          product_id?: string
          project_id?: string
          state?: string
          to_url?: string | null
          turn_id?: string | null
          updated_at?: string
          words?: string
          work_before?: number
        }
        Relationships: [
          {
            foreignKeyName: "quarter_product_changes_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quarter_product_changes_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "quarter_products"
            referencedColumns: ["id"]
          },
        ]
      }
      quarter_products: {
        Row: {
          app: boolean
          attempts: number
          brief: string
          build_id: string | null
          created_at: string
          credits: number | null
          id: string
          live_project_id: string | null
          live_url: string | null
          note: string | null
          paid_at: string | null
          partner_id: string
          price_fixed: boolean
          price_usd: string | null
          project_id: string
          state: string
          told_at: string | null
          trial_expired_notice_at: string | null
          trial_notice_after: string
          trial_started_at: string | null
          trial_warning_at: string | null
          turn_id: string | null
          updated_at: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          app?: boolean
          attempts?: number
          brief: string
          build_id?: string | null
          created_at?: string
          credits?: number | null
          id?: string
          live_project_id?: string | null
          live_url?: string | null
          note?: string | null
          paid_at?: string | null
          partner_id: string
          price_fixed?: boolean
          price_usd?: string | null
          project_id: string
          state?: string
          told_at?: string | null
          trial_expired_notice_at?: string | null
          trial_notice_after?: string
          trial_started_at?: string | null
          trial_warning_at?: string | null
          turn_id?: string | null
          updated_at?: string
          url?: string | null
        }
        Update: {
          app?: boolean
          attempts?: number
          brief?: string
          build_id?: string | null
          created_at?: string
          credits?: number | null
          id?: string
          live_project_id?: string | null
          live_url?: string | null
          note?: string | null
          paid_at?: string | null
          partner_id?: string
          price_fixed?: boolean
          price_usd?: string | null
          project_id?: string
          state?: string
          told_at?: string | null
          trial_expired_notice_at?: string | null
          trial_notice_after?: string
          trial_started_at?: string | null
          trial_warning_at?: string | null
          turn_id?: string | null
          updated_at?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quarter_products_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: true
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      quarter_saved_progress: {
        Row: {
          data: NonNullable<Json>
          place: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          data: NonNullable<Json>
          place: string
          updated_at?: string
          user_id: string
        }
        Update: {
          data?: NonNullable<Json>
          place?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      quarter_store_accounts: {
        Row: {
          app_found: boolean
          checked_at: string
          connected_by: string | null
          created_at: string
          label: string
          partner_id: string
          sealed: string | null
          signing_sealed: string | null
          store: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          app_found?: boolean
          checked_at?: string
          connected_by?: string | null
          created_at?: string
          label?: string
          partner_id: string
          sealed?: string | null
          signing_sealed?: string | null
          store: string
          updated_at?: string
        }
        Update: {
          app_found?: boolean
          checked_at?: string
          connected_by?: string | null
          created_at?: string
          label?: string
          partner_id?: string
          sealed?: string | null
          signing_sealed?: string | null
          store?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quarter_store_accounts_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      quarter_store_sends: {
        Row: {
          build_id: string | null
          created_at: string
          failure: string | null
          finished_at: string | null
          id: string
          partner_id: string
          sent_by: string | null
          status: string
          store: string
          version_code: number | null
          what: string
        }
        ComputedFields: never
        Insert: {
          build_id?: string | null
          created_at?: string
          failure?: string | null
          finished_at?: string | null
          id?: string
          partner_id: string
          sent_by?: string | null
          status?: string
          store: string
          version_code?: number | null
          what: string
        }
        Update: {
          build_id?: string | null
          created_at?: string
          failure?: string | null
          finished_at?: string | null
          id?: string
          partner_id?: string
          sent_by?: string | null
          status?: string
          store?: string
          version_code?: number | null
          what?: string
        }
        Relationships: [
          {
            foreignKeyName: "quarter_store_sends_build_id_fkey"
            columns: ["build_id"]
            isOneToOne: false
            referencedRelation: "quarter_app_builds"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quarter_store_sends_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      quarter_store_submissions: {
        Row: {
          account_ready: boolean
          app_name: string
          bundle_id: string | null
          description: string
          partner_id: string
          platform: string
          privacy_url: string
          support_email: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_ready?: boolean
          app_name: string
          bundle_id?: string | null
          description?: string
          partner_id: string
          platform: string
          privacy_url?: string
          support_email?: string
          updated_at?: string
        }
        Update: {
          account_ready?: boolean
          app_name?: string
          bundle_id?: string | null
          description?: string
          partner_id?: string
          platform?: string
          privacy_url?: string
          support_email?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quarter_store_submissions_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: true
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      quarter_unmet_asks: {
        Row: {
          asks: number
          created_at: string
          day: string
          id: string
          surface: string
          topic: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asks?: number
          created_at?: string
          day?: string
          id?: string
          surface: string
          topic: string
          updated_at?: string
        }
        Update: {
          asks?: number
          created_at?: string
          day?: string
          id?: string
          surface?: string
          topic?: string
          updated_at?: string
        }
        Relationships: []
      }
      rails_app_entries: {
        Row: {
          challenge: string
          code_hash: string
          created_at: string
          expires_at: string
          id: string
          origin: string
          partner_id: string
          practice_id: string | null
          session_id: string | null
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          challenge: string
          code_hash: string
          created_at?: string
          expires_at: string
          id?: string
          origin: string
          partner_id: string
          practice_id?: string | null
          session_id?: string | null
          used_at?: string | null
        }
        Update: {
          challenge?: string
          code_hash?: string
          created_at?: string
          expires_at?: string
          id?: string
          origin?: string
          partner_id?: string
          practice_id?: string | null
          session_id?: string | null
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rails_app_entries_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_app_entries_practice_id_fkey"
            columns: ["practice_id"]
            isOneToOne: false
            referencedRelation: "rails_app_practice"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_app_entries_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "rails_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_app_passes: {
        Row: {
          created_at: string
          expires_at: string
          hits: number
          id: string
          origin: string
          partner_id: string
          practice_id: string | null
          session_id: string | null
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          hits?: number
          id?: string
          origin: string
          partner_id: string
          practice_id?: string | null
          session_id?: string | null
          token_hash: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          hits?: number
          id?: string
          origin?: string
          partner_id?: string
          practice_id?: string | null
          session_id?: string | null
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_app_passes_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_app_passes_practice_id_fkey"
            columns: ["practice_id"]
            isOneToOne: false
            referencedRelation: "rails_app_practice"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_app_passes_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "rails_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_app_practice: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          partner_id: string
          review: boolean
          state: NonNullable<Json>
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          partner_id: string
          review?: boolean
          state: NonNullable<Json>
          token_hash: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          partner_id?: string
          review?: boolean
          state?: NonNullable<Json>
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_app_practice_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_app_proposals: {
        Row: {
          ask: string
          created_at: string
          customer_id: string | null
          decided_at: string | null
          expires_at: string
          facts: Json | null
          id: string
          input: NonNullable<Json>
          origin: string
          outcome: Json | null
          partner_id: string
          practice_id: string | null
          return_url: string
          state: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          ask: string
          created_at?: string
          customer_id?: string | null
          decided_at?: string | null
          expires_at: string
          facts?: Json | null
          id?: string
          input?: NonNullable<Json>
          origin: string
          outcome?: Json | null
          partner_id: string
          practice_id?: string | null
          return_url: string
          state?: string
          token_hash: string
        }
        Update: {
          ask?: string
          created_at?: string
          customer_id?: string | null
          decided_at?: string | null
          expires_at?: string
          facts?: Json | null
          id?: string
          input?: NonNullable<Json>
          origin?: string
          outcome?: Json | null
          partner_id?: string
          practice_id?: string | null
          return_url?: string
          state?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_app_proposals_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_app_proposals_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_app_proposals_practice_id_fkey"
            columns: ["practice_id"]
            isOneToOne: false
            referencedRelation: "rails_app_practice"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_bank_openings: {
        Row: {
          account_id: string | null
          account_number: string | null
          created_at: string
          customer_id: string
          partner_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          account_number?: string | null
          created_at?: string
          customer_id: string
          partner_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          account_id?: string | null
          account_number?: string | null
          created_at?: string
          customer_id?: string
          partner_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_bank_openings_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: true
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_bank_openings_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_beneficiaries: {
        Row: {
          account_name: string
          account_number: string
          bank_code: string
          bank_name: string
          created_at: string
          customer_id: string
          id: string
          last_sent_at: string
          partner_id: string
        }
        ComputedFields: never
        Insert: {
          account_name: string
          account_number: string
          bank_code: string
          bank_name: string
          created_at?: string
          customer_id: string
          id?: string
          last_sent_at?: string
          partner_id: string
        }
        Update: {
          account_name?: string
          account_number?: string
          bank_code?: string
          bank_name?: string
          created_at?: string
          customer_id?: string
          id?: string
          last_sent_at?: string
          partner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_beneficiaries_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_beneficiaries_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_card_access_log: {
        Row: {
          card_id: string
          created_at: string
          id: string
          partner_id: string
        }
        ComputedFields: never
        Insert: {
          card_id: string
          created_at?: string
          id?: string
          partner_id: string
        }
        Update: {
          card_id?: string
          created_at?: string
          id?: string
          partner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_card_access_log_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "rails_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_card_access_log_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_card_disputes: {
        Row: {
          card_id: string
          created_at: string
          customer_id: string
          explanation: string
          id: string
          partner_id: string
          reason: string
          status: string
          sudo_dispute_id: string | null
          sudo_transaction_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          card_id: string
          created_at?: string
          customer_id: string
          explanation: string
          id?: string
          partner_id: string
          reason: string
          status?: string
          sudo_dispute_id?: string | null
          sudo_transaction_id: string
          updated_at?: string
        }
        Update: {
          card_id?: string
          created_at?: string
          customer_id?: string
          explanation?: string
          id?: string
          partner_id?: string
          reason?: string
          status?: string
          sudo_dispute_id?: string | null
          sudo_transaction_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_card_disputes_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "rails_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_card_disputes_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_card_ledger: {
        Row: {
          auth: string | null
          card_id: string
          created_at: string
          delta: number
          details: NonNullable<Json>
          id: string
          kind: string
          partner_id: string
          ref: string
        }
        ComputedFields: never
        Insert: {
          auth?: string | null
          card_id: string
          created_at?: string
          delta: number
          details?: NonNullable<Json>
          id?: string
          kind: string
          partner_id: string
          ref: string
        }
        Update: {
          auth?: string | null
          card_id?: string
          created_at?: string
          delta?: number
          details?: NonNullable<Json>
          id?: string
          kind?: string
          partner_id?: string
          ref?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_card_ledger_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "rails_cards"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_cards: {
        Row: {
          brand: string | null
          card_name: string | null
          created_at: string
          currency: string
          customer_id: string
          expiry_month: string | null
          expiry_year: string | null
          frozen_reason: string | null
          funding: string
          id: string
          idempotency_key: string
          masked_pan: string | null
          partner_id: string
          provider: string
          provider_card_id: string | null
          provider_reference: string | null
          status: string
          sudo_card_id: string
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          brand?: string | null
          card_name?: string | null
          created_at?: string
          currency?: string
          customer_id: string
          expiry_month?: string | null
          expiry_year?: string | null
          frozen_reason?: string | null
          funding?: string
          id?: string
          idempotency_key: string
          masked_pan?: string | null
          partner_id: string
          provider?: string
          provider_card_id?: string | null
          provider_reference?: string | null
          status?: string
          sudo_card_id: string
          type?: string
          updated_at?: string
        }
        Update: {
          brand?: string | null
          card_name?: string | null
          created_at?: string
          currency?: string
          customer_id?: string
          expiry_month?: string | null
          expiry_year?: string | null
          frozen_reason?: string | null
          funding?: string
          id?: string
          idempotency_key?: string
          masked_pan?: string | null
          partner_id?: string
          provider?: string
          provider_card_id?: string | null
          provider_reference?: string | null
          status?: string
          sudo_card_id?: string
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_cards_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_cards_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_collection_receipts: {
        Row: {
          amount: number
          collection_id: string
          created_at: string
          delivered_at: string | null
          delivery_attempts: number
          id: string
          next_delivery_at: string
          paid_at: string
          payer: Json | null
          reason: string | null
          session_id: string
          status: string
          transaction_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          collection_id: string
          created_at?: string
          delivered_at?: string | null
          delivery_attempts?: number
          id?: string
          next_delivery_at?: string
          paid_at: string
          payer?: Json | null
          reason?: string | null
          session_id: string
          status: string
          transaction_id?: string | null
        }
        Update: {
          amount?: number
          collection_id?: string
          created_at?: string
          delivered_at?: string | null
          delivery_attempts?: number
          id?: string
          next_delivery_at?: string
          paid_at?: string
          payer?: Json | null
          reason?: string | null
          session_id?: string
          status?: string
          transaction_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rails_collection_receipts_collection_id_fkey"
            columns: ["collection_id"]
            isOneToOne: false
            referencedRelation: "rails_collections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_collection_receipts_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "rails_transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_collections: {
        Row: {
          account_name: string | null
          account_number: string | null
          amount: number
          capacity_released_at: string | null
          created_at: string
          customer_id: string
          expires_at: string | null
          external_reference: string
          fee: number
          id: string
          idempotency_key: string
          paid_at: string | null
          partner_id: string
          provider_account_id: string | null
          request_hash: string
          settlement_account: string
          status: string
          validity_minutes: number
          wallet: boolean
        }
        ComputedFields: never
        Insert: {
          account_name?: string | null
          account_number?: string | null
          amount: number
          capacity_released_at?: string | null
          created_at?: string
          customer_id: string
          expires_at?: string | null
          external_reference: string
          fee?: number
          id?: string
          idempotency_key: string
          paid_at?: string | null
          partner_id: string
          provider_account_id?: string | null
          request_hash: string
          settlement_account: string
          status?: string
          validity_minutes: number
          wallet?: boolean
        }
        Update: {
          account_name?: string | null
          account_number?: string | null
          amount?: number
          capacity_released_at?: string | null
          created_at?: string
          customer_id?: string
          expires_at?: string | null
          external_reference?: string
          fee?: number
          id?: string
          idempotency_key?: string
          paid_at?: string | null
          partner_id?: string
          provider_account_id?: string | null
          request_hash?: string
          settlement_account?: string
          status?: string
          validity_minutes?: number
          wallet?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "rails_collections_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_collections_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_connect_accounts: {
        Row: {
          account_name: string | null
          account_number: string | null
          auto_payout: boolean
          bank_code: string | null
          created_at: string
          customer_id: string | null
          email: string | null
          id: string
          is_business: boolean
          name: string
          partner_id: string
          reference: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_name?: string | null
          account_number?: string | null
          auto_payout?: boolean
          bank_code?: string | null
          created_at?: string
          customer_id?: string | null
          email?: string | null
          id?: string
          is_business?: boolean
          name: string
          partner_id: string
          reference?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          account_name?: string | null
          account_number?: string | null
          auto_payout?: boolean
          bank_code?: string | null
          created_at?: string
          customer_id?: string | null
          email?: string | null
          id?: string
          is_business?: boolean
          name?: string
          partner_id?: string
          reference?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_connect_accounts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_connect_accounts_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_connect_entries: {
        Row: {
          account_id: string
          amount: number
          available_at: string | null
          created_at: string
          id: string
          kind: string
          partner_id: string
          payment_id: string | null
          payout_id: string | null
          refund_id: string | null
        }
        ComputedFields: never
        Insert: {
          account_id: string
          amount: number
          available_at?: string | null
          created_at?: string
          id?: string
          kind: string
          partner_id: string
          payment_id?: string | null
          payout_id?: string | null
          refund_id?: string | null
        }
        Update: {
          account_id?: string
          amount?: number
          available_at?: string | null
          created_at?: string
          id?: string
          kind?: string
          partner_id?: string
          payment_id?: string | null
          payout_id?: string | null
          refund_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rails_connect_entries_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "rails_connect_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_connect_entries_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_connect_entries_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "rails_connect_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_connect_entries_payout_id_fkey"
            columns: ["payout_id"]
            isOneToOne: false
            referencedRelation: "rails_connect_payouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_connect_entries_refund_id_fkey"
            columns: ["refund_id"]
            isOneToOne: false
            referencedRelation: "rails_connect_refunds"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_connect_payments: {
        Row: {
          account_name: string | null
          account_number: string | null
          amount: number
          checked_at: string
          created_at: string
          dispute: Json | null
          expires_at: string | null
          fee: number
          hold_hours: number
          id: string
          idempotency_key: string
          link_id: string | null
          manual_release: boolean
          metadata: NonNullable<Json>
          paid_at: string | null
          partner_id: string
          payer: Json | null
          payer_note: NonNullable<Json>
          provider_account_id: string | null
          reference: string | null
          refunded: number
          release_at: string | null
          released_at: string | null
          session_id: string | null
          shares: NonNullable<Json>
          status: string
          transaction_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_name?: string | null
          account_number?: string | null
          amount: number
          checked_at?: string
          created_at?: string
          dispute?: Json | null
          expires_at?: string | null
          fee?: number
          hold_hours?: number
          id?: string
          idempotency_key: string
          link_id?: string | null
          manual_release?: boolean
          metadata?: NonNullable<Json>
          paid_at?: string | null
          partner_id: string
          payer?: Json | null
          payer_note?: NonNullable<Json>
          provider_account_id?: string | null
          reference?: string | null
          refunded?: number
          release_at?: string | null
          released_at?: string | null
          session_id?: string | null
          shares: NonNullable<Json>
          status?: string
          transaction_id?: string | null
          updated_at?: string
        }
        Update: {
          account_name?: string | null
          account_number?: string | null
          amount?: number
          checked_at?: string
          created_at?: string
          dispute?: Json | null
          expires_at?: string | null
          fee?: number
          hold_hours?: number
          id?: string
          idempotency_key?: string
          link_id?: string | null
          manual_release?: boolean
          metadata?: NonNullable<Json>
          paid_at?: string | null
          partner_id?: string
          payer?: Json | null
          payer_note?: NonNullable<Json>
          provider_account_id?: string | null
          reference?: string | null
          refunded?: number
          release_at?: string | null
          released_at?: string | null
          session_id?: string | null
          shares?: NonNullable<Json>
          status?: string
          transaction_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_connect_payments_link_id_fkey"
            columns: ["link_id"]
            isOneToOne: false
            referencedRelation: "rails_pay_links"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_connect_payments_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_connect_payments_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "rails_transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_connect_payouts: {
        Row: {
          account_id: string
          account_name: string | null
          account_number: string
          amount: number
          bank_code: string
          batch_id: string | null
          checked_at: string
          created_at: string
          fee: number
          id: string
          idempotency_key: string
          note: string | null
          partner_id: string
          send: string
          status: string
          transaction_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          account_name?: string | null
          account_number: string
          amount: number
          bank_code: string
          batch_id?: string | null
          checked_at?: string
          created_at?: string
          fee?: number
          id?: string
          idempotency_key: string
          note?: string | null
          partner_id: string
          send?: string
          status?: string
          transaction_id?: string | null
          updated_at?: string
        }
        Update: {
          account_id?: string
          account_name?: string | null
          account_number?: string
          amount?: number
          bank_code?: string
          batch_id?: string | null
          checked_at?: string
          created_at?: string
          fee?: number
          id?: string
          idempotency_key?: string
          note?: string | null
          partner_id?: string
          send?: string
          status?: string
          transaction_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_connect_payouts_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "rails_connect_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_connect_payouts_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_connect_payouts_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "rails_transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_connect_refunds: {
        Row: {
          account_name: string | null
          account_number: string
          amount: number
          bank_code: string
          checked_at: string
          created_at: string
          id: string
          idempotency_key: string
          partner_id: string
          payment_id: string
          reason: string | null
          send: string
          status: string
          transaction_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_name?: string | null
          account_number: string
          amount: number
          bank_code: string
          checked_at?: string
          created_at?: string
          id?: string
          idempotency_key: string
          partner_id: string
          payment_id: string
          reason?: string | null
          send?: string
          status?: string
          transaction_id?: string | null
          updated_at?: string
        }
        Update: {
          account_name?: string | null
          account_number?: string
          amount?: number
          bank_code?: string
          checked_at?: string
          created_at?: string
          id?: string
          idempotency_key?: string
          partner_id?: string
          payment_id?: string
          reason?: string | null
          send?: string
          status?: string
          transaction_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_connect_refunds_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_connect_refunds_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "rails_connect_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_connect_refunds_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "rails_transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_connect_reviews: {
        Row: {
          amount: number
          created_at: string
          id: string
          paid_at: string | null
          payment_id: string
          reason: string
          session_id: string
          settled_at: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          paid_at?: string | null
          payment_id: string
          reason: string
          session_id: string
          settled_at?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          paid_at?: string | null
          payment_id?: string
          reason?: string
          session_id?: string
          settled_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rails_connect_reviews_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "rails_connect_payments"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_credit_topups: {
        Row: {
          account_name: string | null
          account_number: string | null
          amount_ngn: number
          amount_usd: number
          created_at: string
          dismissed_at: string | null
          expires_at: string | null
          id: string
          idempotency_key: string
          invoice_id: string | null
          paid_amount: number | null
          paid_at: string | null
          partner_id: string
          provider_account_id: string | null
          rate: number
          review_reason: string | null
          session_id: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_name?: string | null
          account_number?: string | null
          amount_ngn: number
          amount_usd: number
          created_at?: string
          dismissed_at?: string | null
          expires_at?: string | null
          id?: string
          idempotency_key: string
          invoice_id?: string | null
          paid_amount?: number | null
          paid_at?: string | null
          partner_id: string
          provider_account_id?: string | null
          rate: number
          review_reason?: string | null
          session_id?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          account_name?: string | null
          account_number?: string | null
          amount_ngn?: number
          amount_usd?: number
          created_at?: string
          dismissed_at?: string | null
          expires_at?: string | null
          id?: string
          idempotency_key?: string
          invoice_id?: string | null
          paid_amount?: number | null
          paid_at?: string | null
          partner_id?: string
          provider_account_id?: string | null
          rate?: number
          review_reason?: string | null
          session_id?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_credit_topups_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "quarter_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_credit_topups_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_crypto_addresses: {
        Row: {
          address: string
          address_id: string | null
          coin: string
          created_at: string
          customer_id: string
          destination_tag: string | null
          id: string
          network: string
          partner_id: string
        }
        ComputedFields: never
        Insert: {
          address: string
          address_id?: string | null
          coin: string
          created_at?: string
          customer_id: string
          destination_tag?: string | null
          id?: string
          network: string
          partner_id: string
        }
        Update: {
          address?: string
          address_id?: string | null
          coin?: string
          created_at?: string
          customer_id?: string
          destination_tag?: string | null
          id?: string
          network?: string
          partner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_crypto_addresses_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_crypto_addresses_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_crypto_checkouts: {
        Row: {
          address: string | null
          address_id: string | null
          amount: number | null
          checked_at: string
          coin: string
          created_at: string
          customer_id: string
          destination_tag: string | null
          expires_at: string
          id: string
          idempotency_key: string
          metadata: NonNullable<Json>
          network: string
          paid_at: string | null
          partner_id: string
          received: number
          reference: string | null
          sale_id: string | null
          settle: string
          settle_note: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          address_id?: string | null
          amount?: number | null
          checked_at?: string
          coin: string
          created_at?: string
          customer_id: string
          destination_tag?: string | null
          expires_at: string
          id?: string
          idempotency_key: string
          metadata?: NonNullable<Json>
          network: string
          paid_at?: string | null
          partner_id: string
          received?: number
          reference?: string | null
          sale_id?: string | null
          settle?: string
          settle_note?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          address?: string | null
          address_id?: string | null
          amount?: number | null
          checked_at?: string
          coin?: string
          created_at?: string
          customer_id?: string
          destination_tag?: string | null
          expires_at?: string
          id?: string
          idempotency_key?: string
          metadata?: NonNullable<Json>
          network?: string
          paid_at?: string | null
          partner_id?: string
          received?: number
          reference?: string | null
          sale_id?: string | null
          settle?: string
          settle_note?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_crypto_checkouts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_crypto_checkouts_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_customer_pins: {
        Row: {
          customer_id: string
          failed_attempts: number
          locked_until: string | null
          pin_hash: string
          salt: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          customer_id: string
          failed_attempts?: number
          locked_until?: string | null
          pin_hash: string
          salt: string
          updated_at?: string
        }
        Update: {
          customer_id?: string
          failed_attempts?: number
          locked_until?: string | null
          pin_hash?: string
          salt?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_customer_pins_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: true
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_customers: {
        Row: {
          account_type: string
          auto_convert: boolean | null
          company_name: string | null
          country: string
          created_at: string
          email: string
          external_ref: string
          first_name: string
          held_at: string | null
          held_note: string | null
          id: string
          income_source: string | null
          kyc_level: number
          kyc_status: string
          kyc_verified_at: string | null
          last_name: string
          occupation: string | null
          partner_id: string
          payout_account_name: string | null
          payout_account_number: string | null
          payout_bank_code: string | null
          payout_bank_name: string | null
          phone: string
          pooled: boolean
          profile_declared_at: string | null
          provider_errors: NonNullable<Json>
          quidax_user_id: string | null
          referral_code: string | null
          registration_number: string | null
          safehaven_account_id: string | null
          safehaven_account_number: string | null
          savings_locked: number
          status: string
          sudo_customer_id: string | null
          username: string | null
        }
        ComputedFields: never
        Insert: {
          account_type?: string
          auto_convert?: boolean | null
          company_name?: string | null
          country?: string
          created_at?: string
          email: string
          external_ref: string
          first_name: string
          held_at?: string | null
          held_note?: string | null
          id?: string
          income_source?: string | null
          kyc_level?: number
          kyc_status?: string
          kyc_verified_at?: string | null
          last_name: string
          occupation?: string | null
          partner_id: string
          payout_account_name?: string | null
          payout_account_number?: string | null
          payout_bank_code?: string | null
          payout_bank_name?: string | null
          phone: string
          pooled?: boolean
          profile_declared_at?: string | null
          provider_errors?: NonNullable<Json>
          quidax_user_id?: string | null
          referral_code?: string | null
          registration_number?: string | null
          safehaven_account_id?: string | null
          safehaven_account_number?: string | null
          savings_locked?: number
          status?: string
          sudo_customer_id?: string | null
          username?: string | null
        }
        Update: {
          account_type?: string
          auto_convert?: boolean | null
          company_name?: string | null
          country?: string
          created_at?: string
          email?: string
          external_ref?: string
          first_name?: string
          held_at?: string | null
          held_note?: string | null
          id?: string
          income_source?: string | null
          kyc_level?: number
          kyc_status?: string
          kyc_verified_at?: string | null
          last_name?: string
          occupation?: string | null
          partner_id?: string
          payout_account_name?: string | null
          payout_account_number?: string | null
          payout_bank_code?: string | null
          payout_bank_name?: string | null
          phone?: string
          pooled?: boolean
          profile_declared_at?: string | null
          provider_errors?: NonNullable<Json>
          quidax_user_id?: string | null
          referral_code?: string | null
          registration_number?: string | null
          safehaven_account_id?: string | null
          safehaven_account_number?: string | null
          savings_locked?: number
          status?: string
          sudo_customer_id?: string | null
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rails_customers_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_email_log: {
        Row: {
          accepted: boolean
          created_at: string
          id: string
          kind: string
          partner_id: string
          provider_id: string | null
          recipient: string
          reference: string | null
          sender: string
        }
        ComputedFields: never
        Insert: {
          accepted: boolean
          created_at?: string
          id?: string
          kind: string
          partner_id: string
          provider_id?: string | null
          recipient: string
          reference?: string | null
          sender: string
        }
        Update: {
          accepted?: boolean
          created_at?: string
          id?: string
          kind?: string
          partner_id?: string
          provider_id?: string | null
          recipient?: string
          reference?: string | null
          sender?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_email_log_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_fee_defaults: {
        Row: {
          note: string | null
          operation: string
          rule: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          note?: string | null
          operation: string
          rule?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          note?: string | null
          operation?: string
          rule?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      rails_identity_access_log: {
        Row: {
          actor_user_id: string
          created_at: string
          customer_id: string | null
          id: string
          reason: string
          record_id: string
        }
        ComputedFields: never
        Insert: {
          actor_user_id: string
          created_at?: string
          customer_id?: string | null
          id?: string
          reason: string
          record_id: string
        }
        Update: {
          actor_user_id?: string
          created_at?: string
          customer_id?: string | null
          id?: string
          reason?: string
          record_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_identity_access_log_record_id_fkey"
            columns: ["record_id"]
            isOneToOne: false
            referencedRelation: "rails_identity_vault"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_identity_sessions: {
        Row: {
          created_at: string
          identity_id: string
          identity_type: string
          number_hash: string
          partner_id: string
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          identity_id: string
          identity_type: string
          number_hash: string
          partner_id: string
          verified_at?: string | null
        }
        Update: {
          created_at?: string
          identity_id?: string
          identity_type?: string
          number_hash?: string
          partner_id?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rails_identity_sessions_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_identity_vault: {
        Row: {
          created_at: string
          customer_id: string | null
          details_sealed: string | null
          id: string
          identity_id: string | null
          kind: string
          last4: string
          number_mac: string
          number_sealed: string
          partner_id: string | null
          status: string
          updated_at: string
          verification_id: string | null
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id?: string | null
          details_sealed?: string | null
          id?: string
          identity_id?: string | null
          kind: string
          last4: string
          number_mac: string
          number_sealed: string
          partner_id?: string | null
          status?: string
          updated_at?: string
          verification_id?: string | null
          verified_at?: string | null
        }
        Update: {
          created_at?: string
          customer_id?: string | null
          details_sealed?: string | null
          id?: string
          identity_id?: string | null
          kind?: string
          last4?: string
          number_mac?: string
          number_sealed?: string
          partner_id?: string | null
          status?: string
          updated_at?: string
          verification_id?: string | null
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rails_identity_vault_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_identity_vault_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_identity_vault_verification_id_fkey"
            columns: ["verification_id"]
            isOneToOne: false
            referencedRelation: "rails_verifications"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_key_minutes: {
        Row: {
          hits: number
          key_id: string
          minute: string
        }
        ComputedFields: never
        Insert: {
          hits?: number
          key_id: string
          minute: string
        }
        Update: {
          hits?: number
          key_id?: string
          minute?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_key_minutes_key_id_fkey"
            columns: ["key_id"]
            isOneToOne: false
            referencedRelation: "rails_partner_keys"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_key_spends: {
        Row: {
          amount: number
          created_at: string
          key_id: string
          ref: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          key_id: string
          ref: string
        }
        Update: {
          amount?: number
          created_at?: string
          key_id?: string
          ref?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_key_spends_key_id_fkey"
            columns: ["key_id"]
            isOneToOne: false
            referencedRelation: "rails_partner_keys"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_level_rules: {
        Row: {
          level: number
          rule: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          level: number
          rule?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          level?: number
          rule?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      rails_login_codes: {
        Row: {
          attempts: number
          code_hash: string
          created_at: string
          customer_id: string
          expires_at: string
          id: string
          partner_id: string
          purpose: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          code_hash: string
          created_at?: string
          customer_id: string
          expires_at: string
          id?: string
          partner_id: string
          purpose: string
          used_at?: string | null
        }
        Update: {
          attempts?: number
          code_hash?: string
          created_at?: string
          customer_id?: string
          expires_at?: string
          id?: string
          partner_id?: string
          purpose?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rails_login_codes_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_login_codes_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_owner_checks: {
        Row: {
          charge_status: string
          created_at: string
          decided_at: string | null
          id: string
          partner_id: string
          provider_session_id: string | null
          provider_url: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          charge_status?: string
          created_at?: string
          decided_at?: string | null
          id?: string
          partner_id: string
          provider_session_id?: string | null
          provider_url?: string | null
          status?: string
        }
        Update: {
          charge_status?: string
          created_at?: string
          decided_at?: string | null
          id?: string
          partner_id?: string
          provider_session_id?: string | null
          provider_url?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_owner_checks_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_partner_balances: {
        Row: {
          balance: number
          currency: string
          partner_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          balance?: number
          currency: string
          partner_id: string
          updated_at?: string
        }
        Update: {
          balance?: number
          currency?: string
          partner_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_partner_balances_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_partner_credits: {
        Row: {
          amount_usd: number
          created_at: string
          details: NonNullable<Json>
          id: string
          kind: string
          partner_id: string
          ref: string
        }
        ComputedFields: never
        Insert: {
          amount_usd: number
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          kind: string
          partner_id: string
          ref: string
        }
        Update: {
          amount_usd?: number
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          kind?: string
          partner_id?: string
          ref?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_partner_credits_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_partner_keys: {
        Row: {
          allowed_ips: string[]
          created_at: string
          daily_limit_ngn: number | null
          id: string
          key_hash: string
          key_prefix: string
          last_used_at: string | null
          mode: string
          partner_id: string
          rate_per_minute: number | null
          revoked_at: string | null
          scope: string
        }
        ComputedFields: never
        Insert: {
          allowed_ips?: string[]
          created_at?: string
          daily_limit_ngn?: number | null
          id?: string
          key_hash: string
          key_prefix: string
          last_used_at?: string | null
          mode?: string
          partner_id: string
          rate_per_minute?: number | null
          revoked_at?: string | null
          scope?: string
        }
        Update: {
          allowed_ips?: string[]
          created_at?: string
          daily_limit_ngn?: number | null
          id?: string
          key_hash?: string
          key_prefix?: string
          last_used_at?: string | null
          mode?: string
          partner_id?: string
          rate_per_minute?: number | null
          revoked_at?: string | null
          scope?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_partner_keys_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_partner_members: {
        Row: {
          created_at: string
          email: string
          id: string
          invited_by: string
          joined_at: string | null
          name: string | null
          partner_id: string
          role: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          invited_by: string
          joined_at?: string | null
          name?: string | null
          partner_id: string
          role: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          invited_by?: string
          joined_at?: string | null
          name?: string | null
          partner_id?: string
          role?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rails_partner_members_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_partner_payouts: {
        Row: {
          account_name: string | null
          account_number: string
          amount: number
          bank_code: string
          created_at: string
          currency: string
          details: NonNullable<Json>
          fee: number
          id: string
          idempotency_key: string
          partner_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_name?: string | null
          account_number: string
          amount: number
          bank_code: string
          created_at?: string
          currency?: string
          details?: NonNullable<Json>
          fee?: number
          id?: string
          idempotency_key: string
          partner_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          account_name?: string | null
          account_number?: string
          amount?: number
          bank_code?: string
          created_at?: string
          currency?: string
          details?: NonNullable<Json>
          fee?: number
          id?: string
          idempotency_key?: string
          partner_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_partner_payouts_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_partners: {
        Row: {
          akawo: boolean
          app_design: Json | null
          assistant_enabled: boolean
          auto_convert: boolean
          blocked_products: string[]
          brand_color: string | null
          brief: string | null
          card_details_access: boolean
          card_funding: string | null
          connect_hold_hours: number | null
          connect_manual_release: boolean
          created_at: string
          custard_direct_at: string | null
          custard_guidance_version: number | null
          custard_link_checked_at: string | null
          custard_link_state: string | null
          custard_mode: string | null
          custard_workspace_id: string | null
          custom_app_paid_at: string | null
          customer_alerts_enabled: boolean
          developer_access: boolean | null
          email_from: string | null
          email_key: string | null
          embed_origins: string[]
          exchange_fee_bps: number
          exchange_fee_usdt: number
          fee_schedule: NonNullable<Json>
          go_live_requested_at: string | null
          id: string
          identity_address_workflow_id: string | null
          identity_details: boolean
          identity_workflow_id: string | null
          launch_paid_at: string | null
          launch_scope: string[] | null
          level_enforced_from: string | null
          level_enforcement: string
          logo_url: string | null
          marketing_email: string | null
          marketing_opt_in: boolean
          marketing_opted_at: string | null
          markups: NonNullable<Json>
          name: string
          owner_email: string | null
          owner_identity_id: string | null
          owner_user_id: string | null
          owner_verified_at: string | null
          owner_verified_name: string | null
          parts: string[] | null
          product_type: string | null
          reply_to_email: string | null
          revenue_share_pct: number
          savings: boolean
          sender_name: string | null
          settlement_account_name: string | null
          settlement_account_number: string | null
          settlement_bank_code: string | null
          settlement_bank_name: string | null
          signup_enabled: boolean
          site_host: string | null
          site_host_status: string | null
          site_slug: string | null
          start_path: string | null
          status: string
          support_agent_id: string | null
          thrift: boolean
          updated_at: string
          web_host: string | null
          web_host_status: string | null
          webhook_secret: string | null
          webhook_url: string | null
        }
        ComputedFields: never
        Insert: {
          akawo?: boolean
          app_design?: Json | null
          assistant_enabled?: boolean
          auto_convert?: boolean
          blocked_products?: string[]
          brand_color?: string | null
          brief?: string | null
          card_details_access?: boolean
          card_funding?: string | null
          connect_hold_hours?: number | null
          connect_manual_release?: boolean
          created_at?: string
          custard_direct_at?: string | null
          custard_guidance_version?: number | null
          custard_link_checked_at?: string | null
          custard_link_state?: string | null
          custard_mode?: string | null
          custard_workspace_id?: string | null
          custom_app_paid_at?: string | null
          customer_alerts_enabled?: boolean
          developer_access?: boolean | null
          email_from?: string | null
          email_key?: string | null
          embed_origins?: string[]
          exchange_fee_bps?: number
          exchange_fee_usdt?: number
          fee_schedule?: NonNullable<Json>
          go_live_requested_at?: string | null
          id?: string
          identity_address_workflow_id?: string | null
          identity_details?: boolean
          identity_workflow_id?: string | null
          launch_paid_at?: string | null
          launch_scope?: string[] | null
          level_enforced_from?: string | null
          level_enforcement?: string
          logo_url?: string | null
          marketing_email?: string | null
          marketing_opt_in?: boolean
          marketing_opted_at?: string | null
          markups?: NonNullable<Json>
          name: string
          owner_email?: string | null
          owner_identity_id?: string | null
          owner_user_id?: string | null
          owner_verified_at?: string | null
          owner_verified_name?: string | null
          parts?: string[] | null
          product_type?: string | null
          reply_to_email?: string | null
          revenue_share_pct?: number
          savings?: boolean
          sender_name?: string | null
          settlement_account_name?: string | null
          settlement_account_number?: string | null
          settlement_bank_code?: string | null
          settlement_bank_name?: string | null
          signup_enabled?: boolean
          site_host?: string | null
          site_host_status?: string | null
          site_slug?: string | null
          start_path?: string | null
          status?: string
          support_agent_id?: string | null
          thrift?: boolean
          updated_at?: string
          web_host?: string | null
          web_host_status?: string | null
          webhook_secret?: string | null
          webhook_url?: string | null
        }
        Update: {
          akawo?: boolean
          app_design?: Json | null
          assistant_enabled?: boolean
          auto_convert?: boolean
          blocked_products?: string[]
          brand_color?: string | null
          brief?: string | null
          card_details_access?: boolean
          card_funding?: string | null
          connect_hold_hours?: number | null
          connect_manual_release?: boolean
          created_at?: string
          custard_direct_at?: string | null
          custard_guidance_version?: number | null
          custard_link_checked_at?: string | null
          custard_link_state?: string | null
          custard_mode?: string | null
          custard_workspace_id?: string | null
          custom_app_paid_at?: string | null
          customer_alerts_enabled?: boolean
          developer_access?: boolean | null
          email_from?: string | null
          email_key?: string | null
          embed_origins?: string[]
          exchange_fee_bps?: number
          exchange_fee_usdt?: number
          fee_schedule?: NonNullable<Json>
          go_live_requested_at?: string | null
          id?: string
          identity_address_workflow_id?: string | null
          identity_details?: boolean
          identity_workflow_id?: string | null
          launch_paid_at?: string | null
          launch_scope?: string[] | null
          level_enforced_from?: string | null
          level_enforcement?: string
          logo_url?: string | null
          marketing_email?: string | null
          marketing_opt_in?: boolean
          marketing_opted_at?: string | null
          markups?: NonNullable<Json>
          name?: string
          owner_email?: string | null
          owner_identity_id?: string | null
          owner_user_id?: string | null
          owner_verified_at?: string | null
          owner_verified_name?: string | null
          parts?: string[] | null
          product_type?: string | null
          reply_to_email?: string | null
          revenue_share_pct?: number
          savings?: boolean
          sender_name?: string | null
          settlement_account_name?: string | null
          settlement_account_number?: string | null
          settlement_bank_code?: string | null
          settlement_bank_name?: string | null
          signup_enabled?: boolean
          site_host?: string | null
          site_host_status?: string | null
          site_slug?: string | null
          start_path?: string | null
          status?: string
          support_agent_id?: string | null
          thrift?: boolean
          updated_at?: string
          web_host?: string | null
          web_host_status?: string | null
          webhook_secret?: string | null
          webhook_url?: string | null
        }
        Relationships: []
      }
      rails_pay_links: {
        Row: {
          amount: number | null
          created_at: string
          expires_at: string | null
          hold_hours: number | null
          id: string
          manual_release: boolean | null
          max_amount: number | null
          max_payments: number | null
          metadata: NonNullable<Json>
          min_amount: number | null
          note: string | null
          paid_count: number
          paid_total: number
          partner_id: string
          redirect_url: string | null
          reference: string | null
          reusable: boolean
          slug: string
          splits: NonNullable<Json>
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          created_at?: string
          expires_at?: string | null
          hold_hours?: number | null
          id?: string
          manual_release?: boolean | null
          max_amount?: number | null
          max_payments?: number | null
          metadata?: NonNullable<Json>
          min_amount?: number | null
          note?: string | null
          paid_count?: number
          paid_total?: number
          partner_id: string
          redirect_url?: string | null
          reference?: string | null
          reusable?: boolean
          slug: string
          splits?: NonNullable<Json>
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          amount?: number | null
          created_at?: string
          expires_at?: string | null
          hold_hours?: number | null
          id?: string
          manual_release?: boolean | null
          max_amount?: number | null
          max_payments?: number | null
          metadata?: NonNullable<Json>
          min_amount?: number | null
          note?: string | null
          paid_count?: number
          paid_total?: number
          partner_id?: string
          redirect_url?: string | null
          reference?: string | null
          reusable?: boolean
          slug?: string
          splits?: NonNullable<Json>
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_pay_links_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_product_briefs: {
        Row: {
          approved_at: string
          brief: NonNullable<Json>
          brief_id: string
          created_at: string
          partner_id: string
          schema: string
          version: number
        }
        ComputedFields: never
        Insert: {
          approved_at: string
          brief: NonNullable<Json>
          brief_id: string
          created_at?: string
          partner_id: string
          schema: string
          version: number
        }
        Update: {
          approved_at?: string
          brief?: NonNullable<Json>
          brief_id?: string
          created_at?: string
          partner_id?: string
          schema?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "rails_product_briefs_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: true
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_referrals: {
        Row: {
          created_at: string
          friend_id: string
          id: string
          partner_id: string
          qualified_tx: string | null
          referrer_id: string
          rewarded_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          friend_id: string
          id?: string
          partner_id: string
          qualified_tx?: string | null
          referrer_id: string
          rewarded_at?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          friend_id?: string
          id?: string
          partner_id?: string
          qualified_tx?: string | null
          referrer_id?: string
          rewarded_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_referrals_friend_id_fkey"
            columns: ["friend_id"]
            isOneToOne: true
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_referrals_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_referrals_referrer_id_fkey"
            columns: ["referrer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_remit_sends: {
        Row: {
          address: string
          amount: number
          buy_tx_id: string | null
          checked_at: string | null
          coin: string
          created_at: string
          customer_id: string
          id: string
          kept_reason: string | null
          key: string
          naira: number
          network: string
          partner_id: string
          rate: number
          send_tx_id: string | null
          sent_amount: number | null
          state: string
          to_name: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address: string
          amount: number
          buy_tx_id?: string | null
          checked_at?: string | null
          coin?: string
          created_at?: string
          customer_id: string
          id?: string
          kept_reason?: string | null
          key: string
          naira: number
          network: string
          partner_id: string
          rate: number
          send_tx_id?: string | null
          sent_amount?: number | null
          state?: string
          to_name?: string | null
          updated_at?: string
        }
        Update: {
          address?: string
          amount?: number
          buy_tx_id?: string | null
          checked_at?: string | null
          coin?: string
          created_at?: string
          customer_id?: string
          id?: string
          kept_reason?: string | null
          key?: string
          naira?: number
          network?: string
          partner_id?: string
          rate?: number
          send_tx_id?: string | null
          sent_amount?: number | null
          state?: string
          to_name?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_remit_sends_buy_tx_id_fkey"
            columns: ["buy_tx_id"]
            isOneToOne: false
            referencedRelation: "rails_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_remit_sends_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_remit_sends_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_remit_sends_send_tx_id_fkey"
            columns: ["send_tx_id"]
            isOneToOne: false
            referencedRelation: "rails_transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_reward_entries: {
        Row: {
          amount: number
          available_at: string
          created_at: string
          customer_id: string
          details: NonNullable<Json>
          id: string
          kind: string
          partner_id: string
          promo_id: string | null
          redemption_id: string | null
          referral_id: string | null
          source_ref: string | null
          status: string
          tx_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          available_at?: string
          created_at?: string
          customer_id: string
          details?: NonNullable<Json>
          id?: string
          kind: string
          partner_id: string
          promo_id?: string | null
          redemption_id?: string | null
          referral_id?: string | null
          source_ref?: string | null
          status?: string
          tx_id?: string | null
        }
        Update: {
          amount?: number
          available_at?: string
          created_at?: string
          customer_id?: string
          details?: NonNullable<Json>
          id?: string
          kind?: string
          partner_id?: string
          promo_id?: string | null
          redemption_id?: string | null
          referral_id?: string | null
          source_ref?: string | null
          status?: string
          tx_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rails_reward_entries_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_reward_entries_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_reward_entries_promo_id_fkey"
            columns: ["promo_id"]
            isOneToOne: false
            referencedRelation: "rails_reward_promos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_reward_entries_redemption_id_fkey"
            columns: ["redemption_id"]
            isOneToOne: false
            referencedRelation: "rails_reward_redemptions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_reward_entries_referral_id_fkey"
            columns: ["referral_id"]
            isOneToOne: false
            referencedRelation: "rails_referrals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_reward_entries_tx_id_fkey"
            columns: ["tx_id"]
            isOneToOne: false
            referencedRelation: "rails_transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_reward_events: {
        Row: {
          attempts: number
          created_at: string
          delivered_at: string | null
          id: string
          next_attempt_at: string
          partner_id: string
          payload: NonNullable<Json>
          type: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          delivered_at?: string | null
          id?: string
          next_attempt_at?: string
          partner_id: string
          payload: NonNullable<Json>
          type: string
        }
        Update: {
          attempts?: number
          created_at?: string
          delivered_at?: string | null
          id?: string
          next_attempt_at?: string
          partner_id?: string
          payload?: NonNullable<Json>
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_reward_events_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_reward_fundings: {
        Row: {
          account_name: string | null
          account_number: string | null
          amount: number
          created_at: string
          dismissed_at: string | null
          expires_at: string | null
          fee: number
          id: string
          idempotency_key: string
          net: number
          paid_amount: number | null
          paid_at: string | null
          partner_id: string
          provider_account_id: string | null
          review_reason: string | null
          session_id: string | null
          source: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_name?: string | null
          account_number?: string | null
          amount: number
          created_at?: string
          dismissed_at?: string | null
          expires_at?: string | null
          fee?: number
          id?: string
          idempotency_key: string
          net: number
          paid_amount?: number | null
          paid_at?: string | null
          partner_id: string
          provider_account_id?: string | null
          review_reason?: string | null
          session_id?: string | null
          source: string
          status?: string
          updated_at?: string
        }
        Update: {
          account_name?: string | null
          account_number?: string | null
          amount?: number
          created_at?: string
          dismissed_at?: string | null
          expires_at?: string | null
          fee?: number
          id?: string
          idempotency_key?: string
          net?: number
          paid_amount?: number | null
          paid_at?: string | null
          partner_id?: string
          provider_account_id?: string | null
          review_reason?: string | null
          session_id?: string | null
          source?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_reward_fundings_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_reward_programs: {
        Row: {
          alerted_for: string | null
          auto_fund_from: string | null
          auto_fund_pct: number
          cashback: NonNullable<Json>
          created_at: string
          enabled: boolean
          low_alert: number
          min_redeem: number
          partner_id: string
          referral: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alerted_for?: string | null
          auto_fund_from?: string | null
          auto_fund_pct?: number
          cashback?: NonNullable<Json>
          created_at?: string
          enabled?: boolean
          low_alert?: number
          min_redeem?: number
          partner_id: string
          referral?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          alerted_for?: string | null
          auto_fund_from?: string | null
          auto_fund_pct?: number
          cashback?: NonNullable<Json>
          created_at?: string
          enabled?: boolean
          low_alert?: number
          min_redeem?: number
          partner_id?: string
          referral?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_reward_programs_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: true
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_reward_promo_tries: {
        Row: {
          created_at: string
          customer_id: string
          id: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          id?: never
        }
        Update: {
          created_at?: string
          customer_id?: string
          id?: never
        }
        Relationships: [
          {
            foreignKeyName: "rails_reward_promo_tries_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_reward_promos: {
        Row: {
          active: boolean
          amount: number
          code: string
          created_at: string
          ends_at: string | null
          id: string
          max_uses: number
          partner_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          amount: number
          code: string
          created_at?: string
          ends_at?: string | null
          id?: string
          max_uses: number
          partner_id: string
        }
        Update: {
          active?: boolean
          amount?: number
          code?: string
          created_at?: string
          ends_at?: string | null
          id?: string
          max_uses?: number
          partner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_reward_promos_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_reward_redemptions: {
        Row: {
          amount: number
          checked_at: string | null
          created_at: string
          customer_id: string
          destination: string
          details: NonNullable<Json>
          id: string
          idempotency_key: string
          partner_id: string
          send: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          checked_at?: string | null
          created_at?: string
          customer_id: string
          destination: string
          details?: NonNullable<Json>
          id?: string
          idempotency_key: string
          partner_id: string
          send?: string
          status?: string
          updated_at?: string
        }
        Update: {
          amount?: number
          checked_at?: string | null
          created_at?: string
          customer_id?: string
          destination?: string
          details?: NonNullable<Json>
          id?: string
          idempotency_key?: string
          partner_id?: string
          send?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_reward_redemptions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_reward_redemptions_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_savings_entries: {
        Row: {
          amount: number
          created_at: string
          customer_id: string
          goal_id: string
          id: string
          idempotency_key: string
          partner_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          customer_id: string
          goal_id: string
          id?: string
          idempotency_key: string
          partner_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          customer_id?: string
          goal_id?: string
          id?: string
          idempotency_key?: string
          partner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_savings_entries_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_savings_entries_goal_id_fkey"
            columns: ["goal_id"]
            isOneToOne: false
            referencedRelation: "rails_savings_goals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_savings_entries_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_savings_goals: {
        Row: {
          auto: boolean
          auto_tried_on: string | null
          break_at: string | null
          break_fee: number | null
          break_state: string | null
          break_tx: string | null
          created_at: string
          customer_id: string
          id: string
          keep: number | null
          keep_tries: number
          kind: string
          name: string
          partner_id: string
          plan_amount: number | null
          plan_every: string | null
          release_on: string
          released_at: string | null
          saved: number
          started_on: string
          status: string
          target: number
        }
        ComputedFields: never
        Insert: {
          auto?: boolean
          auto_tried_on?: string | null
          break_at?: string | null
          break_fee?: number | null
          break_state?: string | null
          break_tx?: string | null
          created_at?: string
          customer_id: string
          id?: string
          keep?: number | null
          keep_tries?: number
          kind?: string
          name: string
          partner_id: string
          plan_amount?: number | null
          plan_every?: string | null
          release_on: string
          released_at?: string | null
          saved?: number
          started_on: string
          status?: string
          target: number
        }
        Update: {
          auto?: boolean
          auto_tried_on?: string | null
          break_at?: string | null
          break_fee?: number | null
          break_state?: string | null
          break_tx?: string | null
          created_at?: string
          customer_id?: string
          id?: string
          keep?: number | null
          keep_tries?: number
          kind?: string
          name?: string
          partner_id?: string
          plan_amount?: number | null
          plan_every?: string | null
          release_on?: string
          released_at?: string | null
          saved?: number
          started_on?: string
          status?: string
          target?: number
        }
        Relationships: [
          {
            foreignKeyName: "rails_savings_goals_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_savings_goals_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_savings_spends: {
        Row: {
          amount: number
          created_at: string
          customer_id: string
          key: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          customer_id: string
          key: string
        }
        Update: {
          amount?: number
          created_at?: string
          customer_id?: string
          key?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_savings_spends_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_sessions: {
        Row: {
          assistant_calls: number
          capabilities: string[]
          created_at: string
          customer_id: string
          expires_at: string
          id: string
          last_seen_at: string | null
          opened_by: string
          partner_id: string
          return_url: string | null
          target_level: number
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          assistant_calls?: number
          capabilities?: string[]
          created_at?: string
          customer_id: string
          expires_at: string
          id?: string
          last_seen_at?: string | null
          opened_by?: string
          partner_id: string
          return_url?: string | null
          target_level?: number
          token_hash: string
        }
        Update: {
          assistant_calls?: number
          capabilities?: string[]
          created_at?: string
          customer_id?: string
          expires_at?: string
          id?: string
          last_seen_at?: string | null
          opened_by?: string
          partner_id?: string
          return_url?: string | null
          target_level?: number
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_sessions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_sessions_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_signups: {
        Row: {
          attempts: number
          code_hash: string
          completed_at: string | null
          created_at: string
          customer_id: string | null
          email: string
          email_verified_at: string | null
          expires_at: string
          first_name: string | null
          id: string
          identity_checks: number
          identity_id: string | null
          identity_type: string | null
          last_name: string | null
          otp_attempts: number
          partner_id: string
          phone: string | null
          referral_code: string | null
          token_expires_at: string | null
          token_hash: string | null
          username: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          code_hash: string
          completed_at?: string | null
          created_at?: string
          customer_id?: string | null
          email: string
          email_verified_at?: string | null
          expires_at: string
          first_name?: string | null
          id?: string
          identity_checks?: number
          identity_id?: string | null
          identity_type?: string | null
          last_name?: string | null
          otp_attempts?: number
          partner_id: string
          phone?: string | null
          referral_code?: string | null
          token_expires_at?: string | null
          token_hash?: string | null
          username?: string | null
        }
        Update: {
          attempts?: number
          code_hash?: string
          completed_at?: string | null
          created_at?: string
          customer_id?: string | null
          email?: string
          email_verified_at?: string | null
          expires_at?: string
          first_name?: string | null
          id?: string
          identity_checks?: number
          identity_id?: string | null
          identity_type?: string | null
          last_name?: string | null
          otp_attempts?: number
          partner_id?: string
          phone?: string | null
          referral_code?: string | null
          token_expires_at?: string | null
          token_hash?: string | null
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rails_signups_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_support_messages: {
        Row: {
          body: string
          client_key: string | null
          created_at: string
          customer_id: string
          id: string
          partner_id: string
          sender: string
          staff_name: string | null
          staff_user_id: string | null
          thread_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          client_key?: string | null
          created_at?: string
          customer_id: string
          id?: string
          partner_id: string
          sender: string
          staff_name?: string | null
          staff_user_id?: string | null
          thread_id: string
        }
        Update: {
          body?: string
          client_key?: string | null
          created_at?: string
          customer_id?: string
          id?: string
          partner_id?: string
          sender?: string
          staff_name?: string | null
          staff_user_id?: string | null
          thread_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_support_messages_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_support_messages_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_support_messages_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "rails_support_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_support_threads: {
        Row: {
          closed_at: string | null
          created_at: string
          customer_id: string
          customer_unread: boolean
          handed_over: boolean
          id: string
          last_message_at: string
          partner_id: string
          preview: string
          status: string
          waiting: boolean
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          created_at?: string
          customer_id: string
          customer_unread?: boolean
          handed_over?: boolean
          id?: string
          last_message_at?: string
          partner_id: string
          preview?: string
          status?: string
          waiting?: boolean
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          customer_id?: string
          customer_unread?: boolean
          handed_over?: boolean
          id?: string
          last_message_at?: string
          partner_id?: string
          preview?: string
          status?: string
          waiting?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "rails_support_threads_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_support_threads_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_swap_quotes: {
        Row: {
          created_at: string
          customer_id: string
          partner_id: string
          quote_id: string
          terms: NonNullable<Json>
          to_currency: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          partner_id: string
          quote_id: string
          terms: NonNullable<Json>
          to_currency: string
        }
        Update: {
          created_at?: string
          customer_id?: string
          partner_id?: string
          quote_id?: string
          terms?: NonNullable<Json>
          to_currency?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_swap_quotes_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_swap_quotes_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_test_customers: {
        Row: {
          country: string
          created_at: string
          email: string
          external_ref: string
          first_name: string
          id: string
          last_name: string
          partner_id: string
          phone: string
        }
        ComputedFields: never
        Insert: {
          country?: string
          created_at?: string
          email: string
          external_ref: string
          first_name: string
          id?: string
          last_name: string
          partner_id: string
          phone: string
        }
        Update: {
          country?: string
          created_at?: string
          email?: string
          external_ref?: string
          first_name?: string
          id?: string
          last_name?: string
          partner_id?: string
          phone?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_test_customers_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_test_objects: {
        Row: {
          created_at: string
          customer_id: string | null
          data: NonNullable<Json>
          id: string
          idempotency_key: string
          kind: string
          partner_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id?: string | null
          data?: NonNullable<Json>
          id?: string
          idempotency_key: string
          kind: string
          partner_id: string
        }
        Update: {
          created_at?: string
          customer_id?: string | null
          data?: NonNullable<Json>
          id?: string
          idempotency_key?: string
          kind?: string
          partner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_test_objects_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_test_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_test_objects_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_thrift_groups: {
        Row: {
          amount: number
          code: string
          created_at: string
          created_by: string
          frequency: string
          id: string
          name: string
          partner_id: string
          slots: number
          started_at: string | null
          starts_on: string | null
          status: string
          turn_order: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          code: string
          created_at?: string
          created_by: string
          frequency: string
          id?: string
          name: string
          partner_id: string
          slots: number
          started_at?: string | null
          starts_on?: string | null
          status?: string
          turn_order?: string
        }
        Update: {
          amount?: number
          code?: string
          created_at?: string
          created_by?: string
          frequency?: string
          id?: string
          name?: string
          partner_id?: string
          slots?: number
          started_at?: string | null
          starts_on?: string | null
          status?: string
          turn_order?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_thrift_groups_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_thrift_groups_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_thrift_join_tries: {
        Row: {
          at: string
          customer_id: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          customer_id: string
        }
        Update: {
          at?: string
          customer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_thrift_join_tries_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_thrift_members: {
        Row: {
          customer_id: string
          group_id: string
          joined_at: string
          partner_id: string
          position: number | null
        }
        ComputedFields: never
        Insert: {
          customer_id: string
          group_id: string
          joined_at?: string
          partner_id: string
          position?: number | null
        }
        Update: {
          customer_id?: string
          group_id?: string
          joined_at?: string
          partner_id?: string
          position?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "rails_thrift_members_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_thrift_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "rails_thrift_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_thrift_members_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_thrift_payments: {
        Row: {
          attempt: number
          created_at: string
          group_id: string
          idempotency_key: string
          partner_id: string
          payer: string
          round: number
        }
        ComputedFields: never
        Insert: {
          attempt: number
          created_at?: string
          group_id: string
          idempotency_key: string
          partner_id: string
          payer: string
          round: number
        }
        Update: {
          attempt?: number
          created_at?: string
          group_id?: string
          idempotency_key?: string
          partner_id?: string
          payer?: string
          round?: number
        }
        Relationships: [
          {
            foreignKeyName: "rails_thrift_payments_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "rails_thrift_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_thrift_payments_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_thrift_payments_payer_fkey"
            columns: ["payer"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_tier_rules: {
        Row: {
          rule: NonNullable<Json>
          tier: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          rule: NonNullable<Json>
          tier: string
          updated_at?: string
        }
        Update: {
          rule?: NonNullable<Json>
          tier?: string
          updated_at?: string
        }
        Relationships: []
      }
      rails_transactions: {
        Row: {
          amount: number
          card_return_checked_at: string | null
          card_return_from: string | null
          card_return_state: string | null
          card_return_to: string | null
          created_at: string
          currency: string
          customer_id: string | null
          details: NonNullable<Json>
          fee: number
          id: string
          idempotency_key: string | null
          kind: string
          partner_id: string
          partner_share: number
          platform_share: number
          provider: string
          provider_ref: string | null
          status: string
          updated_at: string
          rails_tx_commission_earned: number | null
          rails_tx_event_payload: Json | null
          rails_tx_fee_earned: number | null
        }
        ComputedFields:
          | "rails_tx_commission_earned"
          | "rails_tx_event_payload"
          | "rails_tx_fee_earned"
        Insert: {
          amount: number
          card_return_checked_at?: string | null
          card_return_from?: string | null
          card_return_state?: string | null
          card_return_to?: string | null
          created_at?: string
          currency: string
          customer_id?: string | null
          details?: NonNullable<Json>
          fee?: number
          id?: string
          idempotency_key?: string | null
          kind: string
          partner_id: string
          partner_share?: number
          platform_share?: number
          provider: string
          provider_ref?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          amount?: number
          card_return_checked_at?: string | null
          card_return_from?: string | null
          card_return_state?: string | null
          card_return_to?: string | null
          created_at?: string
          currency?: string
          customer_id?: string | null
          details?: NonNullable<Json>
          fee?: number
          id?: string
          idempotency_key?: string | null
          kind?: string
          partner_id?: string
          partner_share?: number
          platform_share?: number
          provider?: string
          provider_ref?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_transactions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_transactions_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_transfer_holds: {
        Row: {
          amount: number
          created_at: string
          customer_id: string
          idempotency_key: string
          partner_id: string
          released_at: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          customer_id: string
          idempotency_key: string
          partner_id: string
          released_at?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          customer_id?: string
          idempotency_key?: string
          partner_id?: string
          released_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rails_transfer_holds_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_transfer_holds_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_treasury_moves: {
        Row: {
          coin: string | null
          coins: number | null
          created_at: string
          fee: number
          id: string
          kind: string
          naira: number
          note: string | null
          provider_id: string | null
          quotation_id: string | null
          reference: string
          sale_id: string | null
          state: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          coin?: string | null
          coins?: number | null
          created_at?: string
          fee?: number
          id?: string
          kind: string
          naira?: number
          note?: string | null
          provider_id?: string | null
          quotation_id?: string | null
          reference: string
          sale_id?: string | null
          state?: string
          updated_at?: string
        }
        Update: {
          coin?: string | null
          coins?: number | null
          created_at?: string
          fee?: number
          id?: string
          kind?: string
          naira?: number
          note?: string | null
          provider_id?: string | null
          quotation_id?: string | null
          reference?: string
          sale_id?: string | null
          state?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_treasury_moves_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "rails_transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_usd_accounts: {
        Row: {
          created_at: string
          customer_id: string
          decline_reasons: NonNullable<Json>
          id: string
          kyc_link: string | null
          opening_fee_charged_at: string | null
          partner_id: string
          provider: string
          provider_account_id: string | null
          provider_customer_id: string | null
          provider_reference: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          decline_reasons?: NonNullable<Json>
          id?: string
          kyc_link?: string | null
          opening_fee_charged_at?: string | null
          partner_id: string
          provider?: string
          provider_account_id?: string | null
          provider_customer_id?: string | null
          provider_reference?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          customer_id?: string
          decline_reasons?: NonNullable<Json>
          id?: string
          kyc_link?: string | null
          opening_fee_charged_at?: string | null
          partner_id?: string
          provider?: string
          provider_account_id?: string | null
          provider_customer_id?: string | null
          provider_reference?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_usd_accounts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_usd_accounts_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_verifications: {
        Row: {
          charge: number
          charge_currency: string
          charge_status: string
          created_at: string
          customer_id: string
          decided_at: string | null
          document_hash: string | null
          id: string
          name_match: boolean | null
          notified_status: string | null
          partner_id: string
          provider: string
          provider_session_id: string | null
          provider_url: string | null
          reason: string | null
          result: NonNullable<Json>
          status: string
          target_level: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          charge?: number
          charge_currency?: string
          charge_status?: string
          created_at?: string
          customer_id: string
          decided_at?: string | null
          document_hash?: string | null
          id?: string
          name_match?: boolean | null
          notified_status?: string | null
          partner_id: string
          provider?: string
          provider_session_id?: string | null
          provider_url?: string | null
          reason?: string | null
          result?: NonNullable<Json>
          status?: string
          target_level?: number
          updated_at?: string
        }
        Update: {
          charge?: number
          charge_currency?: string
          charge_status?: string
          created_at?: string
          customer_id?: string
          decided_at?: string | null
          document_hash?: string | null
          id?: string
          name_match?: boolean | null
          notified_status?: string | null
          partner_id?: string
          provider?: string
          provider_session_id?: string | null
          provider_url?: string | null
          reason?: string | null
          result?: NonNullable<Json>
          status?: string
          target_level?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_verifications_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "rails_customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_verifications_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_wallet_events: {
        Row: {
          attempts: number
          delivered_at: string | null
          id: string
          next_attempt_at: string
          partner_id: string
          payload: NonNullable<Json>
          status: string
          transaction_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          delivered_at?: string | null
          id?: string
          next_attempt_at?: string
          partner_id: string
          payload: NonNullable<Json>
          status: string
          transaction_id: string
        }
        Update: {
          attempts?: number
          delivered_at?: string | null
          id?: string
          next_attempt_at?: string
          partner_id?: string
          payload?: NonNullable<Json>
          status?: string
          transaction_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rails_wallet_events_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "rails_partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rails_wallet_events_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "rails_transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      rails_webhook_events: {
        Row: {
          created_at: string
          event_id: string
          event_type: string | null
          id: string
          payload: NonNullable<Json>
          processed_at: string | null
          provider: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_id: string
          event_type?: string | null
          id?: string
          payload: NonNullable<Json>
          processed_at?: string | null
          provider: string
        }
        Update: {
          created_at?: string
          event_id?: string
          event_type?: string | null
          id?: string
          payload?: NonNullable<Json>
          processed_at?: string | null
          provider?: string
        }
        Relationships: []
      }
      runtime_ledger: {
        Row: {
          created_at: string
          delta_cents: number
          free_after_cents: number
          id: string
          metadata: NonNullable<Json>
          meter: string
          project_id: string | null
          topup_after_cents: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delta_cents: number
          free_after_cents: number
          id?: string
          metadata?: NonNullable<Json>
          meter: string
          project_id?: string | null
          topup_after_cents: number
          user_id: string
        }
        Update: {
          created_at?: string
          delta_cents?: number
          free_after_cents?: number
          id?: string
          metadata?: NonNullable<Json>
          meter?: string
          project_id?: string | null
          topup_after_cents?: number
          user_id?: string
        }
        Relationships: []
      }
      runtime_topup_packs: {
        Row: {
          amount_cents: number
          code: string
          created_at: string
          currency_code: string
          display_amount_minor: number
          is_active: boolean
          label: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          code: string
          created_at?: string
          currency_code: string
          display_amount_minor: number
          is_active?: boolean
          label: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          code?: string
          created_at?: string
          currency_code?: string
          display_amount_minor?: number
          is_active?: boolean
          label?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      shared_app_password_resets: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          project_id: string
          token_hash: string
          used_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          project_id: string
          token_hash: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          project_id?: string
          token_hash?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      shared_app_records: {
        Row: {
          collection: string
          created_at: string
          data: NonNullable<Json>
          id: string
          owner_key: string | null
          project_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          collection: string
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          owner_key?: string | null
          project_id: string
          updated_at?: string
        }
        Update: {
          collection?: string
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          owner_key?: string | null
          project_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shared_app_records_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      shared_app_users: {
        Row: {
          created_at: string
          display_name: string | null
          email: string
          id: string
          password_hash: string
          project_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string | null
          email: string
          id?: string
          password_hash: string
          project_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          email?: string
          id?: string
          password_hash?: string
          project_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shared_app_users_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      shared_backends: {
        Row: {
          api_key: string
          created_at: string
          enabled_at: string
          last_active_at: string
          project_id: string
          row_count: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          api_key: string
          created_at?: string
          enabled_at?: string
          last_active_at?: string
          project_id: string
          row_count?: number
          updated_at?: string
        }
        Update: {
          api_key?: string
          created_at?: string
          enabled_at?: string
          last_active_at?: string
          project_id?: string
          row_count?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shared_backends_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: true
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      stripe_events: {
        Row: {
          id: string
          payload: Json | null
          processed_at: string
          type: string
        }
        ComputedFields: never
        Insert: {
          id: string
          payload?: Json | null
          processed_at?: string
          type: string
        }
        Update: {
          id?: string
          payload?: Json | null
          processed_at?: string
          type?: string
        }
        Relationships: []
      }
      subscriptions: {
        Row: {
          cancel_at_period_end: boolean
          created_at: string
          current_period_end: string | null
          current_period_start: string | null
          environment: string
          id: string
          next_payment_date: string | null
          paystack_authorization_code: string | null
          paystack_customer_code: string | null
          paystack_email_token: string | null
          paystack_subscription_code: string | null
          pending_plan_code: string | null
          plan_code: string
          price_id: string | null
          product_id: string | null
          provider: string
          status: string
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cancel_at_period_end?: boolean
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          environment?: string
          id?: string
          next_payment_date?: string | null
          paystack_authorization_code?: string | null
          paystack_customer_code?: string | null
          paystack_email_token?: string | null
          paystack_subscription_code?: string | null
          pending_plan_code?: string | null
          plan_code: string
          price_id?: string | null
          product_id?: string | null
          provider?: string
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          cancel_at_period_end?: boolean
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          environment?: string
          id?: string
          next_payment_date?: string | null
          paystack_authorization_code?: string | null
          paystack_customer_code?: string | null
          paystack_email_token?: string | null
          paystack_subscription_code?: string | null
          pending_plan_code?: string | null
          plan_code?: string
          price_id?: string | null
          product_id?: string | null
          provider?: string
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      suppressed_emails: {
        Row: {
          created_at: string
          email: string
          id: string
          metadata: Json | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          metadata?: Json | null
          reason: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          metadata?: Json | null
          reason?: string
        }
        Relationships: []
      }
      system_settings: {
        Row: {
          description: string | null
          key: string
          updated_at: string
          updated_by: string | null
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          description?: string | null
          key: string
          updated_at?: string
          updated_by?: string | null
          value: NonNullable<Json>
        }
        Update: {
          description?: string | null
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      tool_loop_calls: {
        Row: {
          brief_chars: number | null
          cached_tokens: number | null
          call_class: string | null
          call_no: number
          compacted: boolean | null
          completed_at: string | null
          completion_tokens: number | null
          created_at: string
          duration_ms: number | null
          error: string | null
          files_read: string[] | null
          files_written: string[] | null
          finish_reason: string | null
          first_token_at: string | null
          history_chars: number | null
          id: string
          knowledge_chars: number | null
          model: string | null
          output_tps: number | null
          progress: boolean | null
          project_id: string | null
          prompt_tokens: number | null
          read_misses: number | null
          recovery: string | null
          request_started_at: string | null
          system_chars: number | null
          tool_calls: string[] | null
          tool_errors: number | null
          tool_ms: number | null
          ttft_ms: number | null
          turn_id: string | null
          uncached_tokens: number | null
          upstream_provider: string | null
          user_id: string | null
          validation_failures: number | null
          validation_ms: number | null
          work_unit: string | null
        }
        ComputedFields: never
        Insert: {
          brief_chars?: number | null
          cached_tokens?: number | null
          call_class?: string | null
          call_no: number
          compacted?: boolean | null
          completed_at?: string | null
          completion_tokens?: number | null
          created_at?: string
          duration_ms?: number | null
          error?: string | null
          files_read?: string[] | null
          files_written?: string[] | null
          finish_reason?: string | null
          first_token_at?: string | null
          history_chars?: number | null
          id?: string
          knowledge_chars?: number | null
          model?: string | null
          output_tps?: number | null
          progress?: boolean | null
          project_id?: string | null
          prompt_tokens?: number | null
          read_misses?: number | null
          recovery?: string | null
          request_started_at?: string | null
          system_chars?: number | null
          tool_calls?: string[] | null
          tool_errors?: number | null
          tool_ms?: number | null
          ttft_ms?: number | null
          turn_id?: string | null
          uncached_tokens?: number | null
          upstream_provider?: string | null
          user_id?: string | null
          validation_failures?: number | null
          validation_ms?: number | null
          work_unit?: string | null
        }
        Update: {
          brief_chars?: number | null
          cached_tokens?: number | null
          call_class?: string | null
          call_no?: number
          compacted?: boolean | null
          completed_at?: string | null
          completion_tokens?: number | null
          created_at?: string
          duration_ms?: number | null
          error?: string | null
          files_read?: string[] | null
          files_written?: string[] | null
          finish_reason?: string | null
          first_token_at?: string | null
          history_chars?: number | null
          id?: string
          knowledge_chars?: number | null
          model?: string | null
          output_tps?: number | null
          progress?: boolean | null
          project_id?: string | null
          prompt_tokens?: number | null
          read_misses?: number | null
          recovery?: string | null
          request_started_at?: string | null
          system_chars?: number | null
          tool_calls?: string[] | null
          tool_errors?: number | null
          tool_ms?: number | null
          ttft_ms?: number | null
          turn_id?: string | null
          uncached_tokens?: number | null
          upstream_provider?: string | null
          user_id?: string | null
          validation_failures?: number | null
          validation_ms?: number | null
          work_unit?: string | null
        }
        Relationships: []
      }
      topup_lots: {
        Row: {
          created_at: string
          credits_granted: number
          credits_remaining: number
          environment: string
          expires_at: string | null
          id: string
          pack_code: string
          stripe_session_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          credits_granted: number
          credits_remaining: number
          environment?: string
          expires_at?: string | null
          id?: string
          pack_code: string
          stripe_session_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          credits_granted?: number
          credits_remaining?: number
          environment?: string
          expires_at?: string | null
          id?: string
          pack_code?: string
          stripe_session_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      turn_economics: {
        Row: {
          agent_rounds: number
          ai_calls: number
          ai_cost_usd_micro: number | null
          browser_cost_usd_micro: number | null
          build_cost_usd_micro: number | null
          build_id: string | null
          build_ms: number | null
          cache_write_tokens: number
          cached_prompt_tokens: number
          completion_tokens: number
          cost_basis: string
          created_at: string
          credits_charged: number
          credits_estimated: number | null
          credits_refunded: number
          credits_reserved: number | null
          deploy_ms: number | null
          economics_cohort: string | null
          feature: string
          free_credits_charged: number
          id: string
          image_cost_usd_micro: number | null
          images_generated: number
          is_auto_fix: boolean
          metadata: NonNullable<Json>
          models: NonNullable<Json>
          operation_id: string | null
          operation_type: string | null
          other_cost_usd_micro: number | null
          paid_credits_charged: number
          project_id: string | null
          prompt_tokens: number
          providers: NonNullable<Json>
          reasoning_tokens: number
          recovery_calls: number
          redundant_calls: number
          refund_reason: string | null
          result: string | null
          retry_calls: number
          retry_count: number
          revision: number | null
          session_id: string | null
          settlement_state: string
          turn_id: string
          updated_at: string
          user_id: string | null
          variable_cost_usd_micro: number | null
          verification_calls: number
          verify_ms: number | null
        }
        ComputedFields: never
        Insert: {
          agent_rounds?: number
          ai_calls?: number
          ai_cost_usd_micro?: number | null
          browser_cost_usd_micro?: number | null
          build_cost_usd_micro?: number | null
          build_id?: string | null
          build_ms?: number | null
          cache_write_tokens?: number
          cached_prompt_tokens?: number
          completion_tokens?: number
          cost_basis?: string
          created_at?: string
          credits_charged?: number
          credits_estimated?: number | null
          credits_refunded?: number
          credits_reserved?: number | null
          deploy_ms?: number | null
          economics_cohort?: string | null
          feature?: string
          free_credits_charged?: number
          id?: string
          image_cost_usd_micro?: number | null
          images_generated?: number
          is_auto_fix?: boolean
          metadata?: NonNullable<Json>
          models?: NonNullable<Json>
          operation_id?: string | null
          operation_type?: string | null
          other_cost_usd_micro?: number | null
          paid_credits_charged?: number
          project_id?: string | null
          prompt_tokens?: number
          providers?: NonNullable<Json>
          reasoning_tokens?: number
          recovery_calls?: number
          redundant_calls?: number
          refund_reason?: string | null
          result?: string | null
          retry_calls?: number
          retry_count?: number
          revision?: number | null
          session_id?: string | null
          settlement_state?: string
          turn_id: string
          updated_at?: string
          user_id?: string | null
          variable_cost_usd_micro?: number | null
          verification_calls?: number
          verify_ms?: number | null
        }
        Update: {
          agent_rounds?: number
          ai_calls?: number
          ai_cost_usd_micro?: number | null
          browser_cost_usd_micro?: number | null
          build_cost_usd_micro?: number | null
          build_id?: string | null
          build_ms?: number | null
          cache_write_tokens?: number
          cached_prompt_tokens?: number
          completion_tokens?: number
          cost_basis?: string
          created_at?: string
          credits_charged?: number
          credits_estimated?: number | null
          credits_refunded?: number
          credits_reserved?: number | null
          deploy_ms?: number | null
          economics_cohort?: string | null
          feature?: string
          free_credits_charged?: number
          id?: string
          image_cost_usd_micro?: number | null
          images_generated?: number
          is_auto_fix?: boolean
          metadata?: NonNullable<Json>
          models?: NonNullable<Json>
          operation_id?: string | null
          operation_type?: string | null
          other_cost_usd_micro?: number | null
          paid_credits_charged?: number
          project_id?: string | null
          prompt_tokens?: number
          providers?: NonNullable<Json>
          reasoning_tokens?: number
          recovery_calls?: number
          redundant_calls?: number
          refund_reason?: string | null
          result?: string | null
          retry_calls?: number
          retry_count?: number
          revision?: number | null
          session_id?: string | null
          settlement_state?: string
          turn_id?: string
          updated_at?: string
          user_id?: string | null
          variable_cost_usd_micro?: number | null
          verification_calls?: number
          verify_ms?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "turn_economics_operation_id_fkey"
            columns: ["operation_id"]
            isOneToOne: false
            referencedRelation: "economic_operations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turn_economics_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      turn_events: {
        Row: {
          created_at: string
          id: string
          kind: string
          payload: NonNullable<Json>
          seq: number
          turn_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          payload?: NonNullable<Json>
          seq: number
          turn_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          payload?: NonNullable<Json>
          seq?: number
          turn_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "turn_events_turn_id_fkey"
            columns: ["turn_id"]
            isOneToOne: false
            referencedRelation: "turns"
            referencedColumns: ["id"]
          },
        ]
      }
      turns: {
        Row: {
          base_revision: number | null
          committed_at: string | null
          committed_revision: number | null
          created_at: string
          credits_charged: number | null
          ended_at: string | null
          error_message: string | null
          heartbeat_at: string | null
          id: string
          last_progress_at: string | null
          last_seq: number
          pending_memory: Json | null
          progress_label: string | null
          project_id: string
          started_at: string
          status: string
          user_id: string
          worker_lease: string | null
        }
        ComputedFields: never
        Insert: {
          base_revision?: number | null
          committed_at?: string | null
          committed_revision?: number | null
          created_at?: string
          credits_charged?: number | null
          ended_at?: string | null
          error_message?: string | null
          heartbeat_at?: string | null
          id?: string
          last_progress_at?: string | null
          last_seq?: number
          pending_memory?: Json | null
          progress_label?: string | null
          project_id: string
          started_at?: string
          status?: string
          user_id: string
          worker_lease?: string | null
        }
        Update: {
          base_revision?: number | null
          committed_at?: string | null
          committed_revision?: number | null
          created_at?: string
          credits_charged?: number | null
          ended_at?: string | null
          error_message?: string | null
          heartbeat_at?: string | null
          id?: string
          last_progress_at?: string | null
          last_seq?: number
          pending_memory?: Json | null
          progress_label?: string | null
          project_id?: string
          started_at?: string
          status?: string
          user_id?: string
          worker_lease?: string | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_wallets: {
        Row: {
          created_at: string
          credit_debt: number
          credits_reserved: number
          current_period_end: string | null
          daily_free_reset_at: string
          daily_free_used: number
          monthly_credits_remaining: number
          monthly_free_reset_at: string
          monthly_free_used: number
          pending_plan_change_at: string | null
          pending_plan_code: string | null
          plan_code: string
          preferred_currency: string
          runtime_first_plan_grant_at: string | null
          runtime_free_balance_cents: number
          runtime_free_reset_at: string
          runtime_topup_balance_cents: number
          runtime_topup_qualified_at: string | null
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          subscription_status: string | null
          topup_credits_remaining: number
          updated_at: string
          user_id: string
          workspace_cap_cents: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          credit_debt?: number
          credits_reserved?: number
          current_period_end?: string | null
          daily_free_reset_at?: string
          daily_free_used?: number
          monthly_credits_remaining?: number
          monthly_free_reset_at?: string
          monthly_free_used?: number
          pending_plan_change_at?: string | null
          pending_plan_code?: string | null
          plan_code?: string
          preferred_currency?: string
          runtime_first_plan_grant_at?: string | null
          runtime_free_balance_cents?: number
          runtime_free_reset_at?: string
          runtime_topup_balance_cents?: number
          runtime_topup_qualified_at?: string | null
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          subscription_status?: string | null
          topup_credits_remaining?: number
          updated_at?: string
          user_id: string
          workspace_cap_cents?: number | null
        }
        Update: {
          created_at?: string
          credit_debt?: number
          credits_reserved?: number
          current_period_end?: string | null
          daily_free_reset_at?: string
          daily_free_used?: number
          monthly_credits_remaining?: number
          monthly_free_reset_at?: string
          monthly_free_used?: number
          pending_plan_change_at?: string | null
          pending_plan_code?: string | null
          plan_code?: string
          preferred_currency?: string
          runtime_first_plan_grant_at?: string | null
          runtime_free_balance_cents?: number
          runtime_free_reset_at?: string
          runtime_topup_balance_cents?: number
          runtime_topup_qualified_at?: string | null
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          subscription_status?: string | null
          topup_credits_remaining?: number
          updated_at?: string
          user_id?: string
          workspace_cap_cents?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "user_wallets_plan_code_fkey"
            columns: ["plan_code"]
            isOneToOne: false
            referencedRelation: "billing_plans"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "user_wallets_preferred_currency_fkey"
            columns: ["preferred_currency"]
            isOneToOne: false
            referencedRelation: "billing_currencies"
            referencedColumns: ["code"]
          },
        ]
      }
      waitlist_announcements: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          cta_label: string | null
          cta_url: string | null
          failed_count: number
          heading: string | null
          id: string
          recipients_total: number
          sent_count: number
          status: string
          subject: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          created_by?: string | null
          cta_label?: string | null
          cta_url?: string | null
          failed_count?: number
          heading?: string | null
          id?: string
          recipients_total?: number
          sent_count?: number
          status?: string
          subject: string
          updated_at?: string
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          cta_label?: string | null
          cta_url?: string | null
          failed_count?: number
          heading?: string | null
          id?: string
          recipients_total?: number
          sent_count?: number
          status?: string
          subject?: string
          updated_at?: string
        }
        Relationships: []
      }
      waitlist_referrals: {
        Row: {
          activated_at: string | null
          counted_at: string
          created_at: string
          id: string
          referred_credited_at: string | null
          referred_email: string
          referred_id: string
          referrer_credited_at: string | null
          referrer_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activated_at?: string | null
          counted_at?: string
          created_at?: string
          id?: string
          referred_credited_at?: string | null
          referred_email: string
          referred_id: string
          referrer_credited_at?: string | null
          referrer_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          activated_at?: string | null
          counted_at?: string
          created_at?: string
          id?: string
          referred_credited_at?: string | null
          referred_email?: string
          referred_id?: string
          referrer_credited_at?: string | null
          referrer_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "waitlist_referrals_referred_id_fkey"
            columns: ["referred_id"]
            isOneToOne: true
            referencedRelation: "waitlist_signups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waitlist_referrals_referrer_id_fkey"
            columns: ["referrer_id"]
            isOneToOne: false
            referencedRelation: "waitlist_signups"
            referencedColumns: ["id"]
          },
        ]
      }
      waitlist_signups: {
        Row: {
          approved_at: string | null
          created_at: string
          email: string
          first_signin_at: string | null
          id: string
          invited_at: string | null
          ip: unknown
          name: string
          notified_at: string | null
          referral_code: string | null
          referral_count: number
          referred_by: string | null
          source: string | null
          status_token: string | null
          updated_at: string
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          created_at?: string
          email: string
          first_signin_at?: string | null
          id?: string
          invited_at?: string | null
          ip?: unknown
          name: string
          notified_at?: string | null
          referral_code?: string | null
          referral_count?: number
          referred_by?: string | null
          source?: string | null
          status_token?: string | null
          updated_at?: string
          user_agent?: string | null
        }
        Update: {
          approved_at?: string | null
          created_at?: string
          email?: string
          first_signin_at?: string | null
          id?: string
          invited_at?: string | null
          ip?: unknown
          name?: string
          notified_at?: string | null
          referral_code?: string | null
          referral_count?: number
          referred_by?: string | null
          source?: string | null
          status_token?: string | null
          updated_at?: string
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "waitlist_signups_referred_by_fkey"
            columns: ["referred_by"]
            isOneToOne: false
            referencedRelation: "waitlist_signups"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_deliveries: {
        Row: {
          attempts: number
          body: string
          created_at: string
          delivered_at: string | null
          event: string
          id: string
          last_error: string | null
          last_status: number | null
          next_retry_at: string
          status: string
          url: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          body: string
          created_at?: string
          delivered_at?: string | null
          event?: string
          id?: string
          last_error?: string | null
          last_status?: number | null
          next_retry_at?: string
          status?: string
          url: string
        }
        Update: {
          attempts?: number
          body?: string
          created_at?: string
          delivered_at?: string | null
          event?: string
          id?: string
          last_error?: string | null
          last_status?: number | null
          next_retry_at?: string
          status?: string
          url?: string
        }
        Relationships: []
      }
    }
    Views: {
      ai_model_quality: {
        Row: {
          avg_autofixes: number | null
          build_success_rate: number | null
          feature: string | null
          followup_fix_rate: number | null
          last_seen_at: string | null
          model: string | null
          provider: string | null
          samples: number | null
          verifier_pass_rate: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      ai_turn_economics_rollup: {
        Row: {
          ai_calls: number | null
          cached_input_tokens: number | null
          calls_without_usage: number | null
          cost_usd: number | null
          errors: number | null
          input_tokens: number | null
          output_tokens: number | null
          project_id: string | null
          retries: number | null
          started_at: string | null
          total_tokens: number | null
          turn_id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_build_costs: {
        Row: {
          entries: number | null
          first_at: string | null
          gross_spent: number | null
          last_at: string | null
          net_spent: number | null
          project_id: string | null
          refunded: number | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      admin_deduct_credits: {
        Args: { _amount: number; _reason?: string; _user_id: string }
        Returns: string
      }
      admin_grant_credit: {
        Args: { _amount: number; _note?: string; _target_user_id: string }
        Returns: string
      }
      admin_grant_credits: {
        Args: {
          _amount: number
          _bucket?: string
          _reason?: string
          _user_id: string
        }
        Returns: undefined
      }
      admin_list_transactions: {
        Args: {
          _limit?: number
          _offset?: number
          _purpose?: string
          _search?: string
          _status?: string
        }
        Returns: {
          amount_minor: number
          channel: string
          created_at: string
          currency_code: string
          environment: string
          id: string
          item_code: string
          paid_at: string
          paystack_reference: string
          purpose: string
          reference: string
          status: string
          total_count: number
          usd_amount_cents: number
          user_email: string
          user_id: string
        }[]
      }
      admin_list_users: {
        Args: { _limit?: number; _offset?: number; _search?: string }
        Returns: {
          avatar_url: string
          created_at: string
          daily_free_used: number
          display_name: string
          email: string
          is_admin: boolean
          monthly_credits_remaining: number
          plan_code: string
          topup_credits_remaining: number
          total_count: number
          user_id: string
        }[]
      }
      admin_refund_ledger: {
        Args: { _ledger_id: string; _reason?: string; _user_id: string }
        Returns: boolean
      }
      admin_set_user_role: {
        Args: {
          _grant: boolean
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: undefined
      }
      apply_monthly_renewal: {
        Args: {
          _current_period_end: string
          _plan_code: string
          _user_id: string
        }
        Returns: undefined
      }
      apply_paystack_backend_slot: {
        Args: {
          _addon_code: string
          _amount_minor: number
          _currency_code: string
          _environment: string
          _project_id: string
          _reference: string
          _user_id: string
        }
        Returns: string
      }
      apply_paystack_domain_slot: {
        Args: {
          _addon_code: string
          _amount_minor: number
          _currency_code: string
          _environment: string
          _project_id: string
          _reference: string
          _user_id: string
        }
        Returns: string
      }
      apply_paystack_marketplace_purchase: {
        Args: {
          _amount_minor: number
          _currency_code: string
          _listing_slug: string
          _reference: string
          _usd_amount_cents: number
          _user_id: string
        }
        Returns: string
      }
      apply_paystack_plan_grant: {
        Args: { _plan_code: string; _reference: string; _user_id: string }
        Returns: undefined
      }
      apply_paystack_runtime_topup: {
        Args: {
          _amount_cents: number
          _metadata?: Json
          _reference: string
          _user_id: string
        }
        Returns: undefined
      }
      apply_paystack_topup: {
        Args: {
          _custom_credits?: number
          _environment: string
          _pack_code: string
          _reference: string
          _user_id: string
        }
        Returns: undefined
      }
      apply_period_end_changes: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      apply_subscription_activated: {
        Args: {
          _current_period_end: string
          _plan_code: string
          _stripe_customer_id: string
          _stripe_subscription_id: string
          _user_id: string
        }
        Returns: undefined
      }
      apply_topup_purchase: {
        Args: {
          _environment: string
          _pack_code: string
          _stripe_session_id: string
          _user_id: string
        }
        Returns: undefined
      }
      available_credits: { Args: { _user_id: string }; Returns: number }
      billing_class_cost_p90: {
        Args: { _class: string; _min_samples?: number }
        Returns: number
      }
      billing_class_effort_p75: {
        Args: { _class: string }
        Returns: {
          p75: number
          samples: number
        }[]
      }
      build_billing_summary: { Args: { _days?: number }; Returns: Json }
      can_enable_managed_backend: {
        Args: { _user_id: string }
        Returns: boolean
      }
      cancel_paystack_plan: {
        Args: { _subscription_code: string; _user_id: string }
        Returns: undefined
      }
      charge_runtime: {
        Args: {
          _amount_cents: number
          _metadata?: Json
          _meter: string
          _project_id: string
          _user_id: string
        }
        Returns: {
          free_after: number
          ok: boolean
          reason: string
          topup_after: number
        }[]
      }
      check_credit_balance: {
        Args: { _amount: number; _user_id: string }
        Returns: boolean
      }
      checkpoint_merge_pages: {
        Args: {
          _pages: Json
          _remaining: Json
          _stage: string
          _turn_id: string
        }
        Returns: boolean
      }
      claim_credit_paused_turn: {
        Args: { _checkpoint_id: string }
        Returns: {
          candidate_files: Json
          checkpoint_id: string
          project_id: string
          result_payload: Json
          turn_id: string
        }[]
      }
      claim_generation_turn: {
        Args: {
          p_project_id: string
          p_stale_seconds?: number
          p_turn_id: string
          p_user_id: string
        }
        Returns: {
          claimed: boolean
          turn_id: string
        }[]
      }
      claim_mobile_subscription_job: {
        Args: { p_caller: string; p_id: string }
        Returns: boolean
      }
      claim_mobile_subscription_run: {
        Args: { p_caller: string; p_id: string }
        Returns: string
      }
      claim_turn_heartbeat: {
        Args: { _lease: string; _turn_id: string }
        Returns: string
      }
      confirm_rails_collection: {
        Args: {
          p_amount: number
          p_collection: string
          p_paid_at: string
          p_session: string
        }
        Returns: {
          amount: number
          collection_id: string
          created_at: string
          delivered_at: string | null
          delivery_attempts: number
          id: string
          next_delivery_at: string
          paid_at: string
          payer: Json | null
          reason: string | null
          session_id: string
          status: string
          transaction_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "rails_collection_receipts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      confirm_rails_credit_topup: {
        Args: {
          p_amount: number
          p_paid_at: string
          p_session: string
          p_topup: string
        }
        Returns: {
          account_name: string | null
          account_number: string | null
          amount_ngn: number
          amount_usd: number
          created_at: string
          dismissed_at: string | null
          expires_at: string | null
          id: string
          idempotency_key: string
          invoice_id: string | null
          paid_amount: number | null
          paid_at: string | null
          partner_id: string
          provider_account_id: string | null
          rate: number
          review_reason: string | null
          session_id: string | null
          status: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "rails_credit_topups"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      credit_runtime: {
        Args: {
          _amount_cents: number
          _bucket?: string
          _metadata?: Json
          _meter: string
          _user_id: string
        }
        Returns: undefined
      }
      decrement_petal_email_usage: {
        Args: { p_project_id: string }
        Returns: undefined
      }
      delete_email: {
        Args: { message_id: number; queue_name: string }
        Returns: boolean
      }
      economics_cohort_report: {
        Args: { _cohort_prefix?: string }
        Returns: Json
      }
      effort_economics_summary: { Args: { _days?: number }; Returns: Json }
      email_queue_dispatch: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      enqueue_email: {
        Args: { payload: Json; queue_name: string }
        Returns: number
      }
      expire_backend_slots: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      expire_domain_slots: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      expire_paystack_plans: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      expire_topup_lots: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      get_preview_share_by_token: {
        Args: { _token: string }
        Returns: {
          allow_comments: boolean
          created_at: string
          created_by: string
          expires_at: string
          id: string
          project_id: string
          revoked_at: string
          token: string
        }[]
      }
      get_project_pageview_stats: {
        Args: { _project_id: string }
        Returns: {
          views_24h: number
          views_30d: number
          views_7d: number
          visitors_30d: number
          visitors_7d: number
        }[]
      }
      grant_credits: {
        Args: {
          _amount: number
          _bucket: string
          _metadata?: Json
          _reason: string
          _user_id: string
        }
        Returns: undefined
      }
      grant_first_paid_plan_runtime_credit: {
        Args: { _plan_code: string; _reference: string; _user_id: string }
        Returns: undefined
      }
      has_full_access: { Args: { _user_id: string }; Returns: boolean }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      increment_petal_email_usage: {
        Args: {
          p_daily_cap: number
          p_monthly_cap: number
          p_project_id: string
        }
        Returns: {
          allowed: boolean
          daily_used: number
          monthly_used: number
          reason: string
        }[]
      }
      is_build_credit_reason: { Args: { _reason: string }; Returns: boolean }
      is_paid_plan: { Args: { _user_id: string }; Returns: boolean }
      marketplace_admin_decide_payout: {
        Args: { p_decision: string; p_id: string; p_note?: string }
        Returns: undefined
      }
      marketplace_admin_list_payouts: {
        Args: { p_status?: string }
        Returns: {
          admin_note: string
          amount_cents: number
          creator_email: string
          creator_id: string
          decided_at: string
          destination: string
          id: string
          method: string
          paid_at: string
          requested_at: string
          status: string
        }[]
      }
      marketplace_admin_set_config: {
        Args: {
          p_commission_bps: number
          p_min_payout_cents: number
          p_payouts_enabled: boolean
        }
        Returns: undefined
      }
      marketplace_cancel_payout: { Args: { p_id: string }; Returns: undefined }
      marketplace_creator_summary: {
        Args: Record<PropertyKey, never>
        Returns: {
          available_cents: number
          commission_cents: number
          gross_cents: number
          min_payout_cents: number
          net_cents: number
          paid_cents: number
          payouts_enabled: boolean
          requested_cents: number
          sales_count: number
        }[]
      }
      marketplace_get_live: {
        Args: { p_slug: string }
        Returns: {
          category: string
          cover_url: string
          creator_id: string
          currency_code: string
          demo_url: string
          description: string
          file_count: number
          id: string
          license_code: string
          open_count: number
          pitch: string
          price_minor: number
          published_at: string
          rating_avg: number
          rating_count: number
          sales_count: number
          screenshots: string[]
          slug: string
          title: string
        }[]
      }
      marketplace_is_enabled: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      marketplace_list_live: {
        Args: Record<PropertyKey, never>
        Returns: {
          category: string
          cover_url: string
          creator_id: string
          currency_code: string
          demo_url: string
          file_count: number
          id: string
          license_code: string
          open_count: number
          pitch: string
          price_minor: number
          published_at: string
          rating_avg: number
          rating_count: number
          sales_count: number
          screenshots: string[]
          slug: string
          title: string
        }[]
      }
      marketplace_list_reviews: {
        Args: { p_slug: string }
        Returns: {
          body: string
          created_at: string
          id: string
          rating: number
          reviewer_avatar: string
          reviewer_name: string
        }[]
      }
      marketplace_open_listing: { Args: { p_slug: string }; Returns: string }
      marketplace_owns_listing: { Args: { p_slug: string }; Returns: boolean }
      marketplace_request_payout: {
        Args: { p_destination: string; p_method: string }
        Returns: string
      }
      marketplace_submit_review: {
        Args: { p_body?: string; p_rating: number; p_slug: string }
        Returns: string
      }
      move_to_dlq: {
        Args: {
          dlq_name: string
          message_id: number
          payload: Json
          source_queue: string
        }
        Returns: number
      }
      operation_credit_purpose: {
        Args: { _produced_revision: boolean; _type: string }
        Returns: string
      }
      operation_economics_report: { Args: { _since?: string }; Returns: Json }
      operation_for_turn_text: { Args: { _turn: string }; Returns: string }
      operation_transition_allowed: {
        Args: { _from: string; _to: string }
        Returns: boolean
      }
      project_screenshot_url: {
        Args: { p_project_id: string }
        Returns: string
      }
      public_project_build_get: {
        Args: { p_id: string }
        Returns: {
          created_at: string
          dist_path: string
          id: string
          project_id: string
          ready_at: string
          status: string
        }[]
      }
      public_project_get: {
        Args: { p_id?: string; p_slug?: string }
        Returns: {
          created_at: string
          hide_petal_badge: boolean
          id: string
          is_featured: boolean
          is_public: boolean
          latest_build_id: string
          owner_id: string
          primary_domain_id: string
          published_at: string
          published_build_id: string
          published_visibility: string
          remix_count: number
          remixed_from_id: string
          site_description: string
          site_icon_url: string
          site_og_image_url: string
          site_title: string
          slug: string
          subdomain: string
          summary: string
          title: string
          updated_at: string
        }[]
      }
      public_projects_list: {
        Args: { p_limit?: number }
        Returns: {
          created_at: string
          hide_petal_badge: boolean
          id: string
          is_featured: boolean
          is_public: boolean
          latest_build_id: string
          owner_id: string
          primary_domain_id: string
          published_at: string
          published_build_id: string
          published_visibility: string
          remix_count: number
          remixed_from_id: string
          site_description: string
          site_icon_url: string
          site_og_image_url: string
          site_title: string
          slug: string
          subdomain: string
          summary: string
          title: string
          updated_at: string
        }[]
      }
      quarter_ask_bump: {
        Args: { p_bucket: string; p_max: number }
        Returns: boolean
      }
      quarter_auth_mail_reserve: {
        Args: {
          p_all: number
          p_asked_by: string
          p_email: string
          p_per_address: number
          p_per_visitor: number
          p_reference: string
        }
        Returns: boolean
      }
      quarter_check_float_notices: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      quarter_cloud_days_due: {
        Args: { p_from: string; p_to: string }
        Returns: {
          day: string
          partner_id: string
        }[]
      }
      quarter_decide_application: {
        Args: {
          p_actor: string
          p_decision: string
          p_note?: string
          p_partner: string
          p_share?: number
        }
        Returns: Json
      }
      quarter_enable_card_float: {
        Args: { p_card_price: number; p_partner: string }
        Returns: string
      }
      quarter_hold_customer: {
        Args: {
          p_actor: string
          p_customer: string
          p_hold: boolean
          p_note?: string
        }
        Returns: Json
      }
      quarter_module_usd: {
        Args: { p_module: string; p_type: string }
        Returns: number
      }
      quarter_modules_on: { Args: { p_partner: string }; Returns: string[] }
      quarter_note_unmet: {
        Args: { p_surface: string; p_topic: string }
        Returns: undefined
      }
      quarter_open_invoice: {
        Args: { p_amount?: number; p_kind: string; p_partner: string }
        Returns: Json
      }
      quarter_open_name_invoice: {
        Args: {
          p_order: string
          p_partner: string
          p_price: number
          p_wholesale: number
        }
        Returns: Json
      }
      quarter_open_scope_invoice: {
        Args: {
          p_amount?: number
          p_kind: string
          p_modules?: string[]
          p_partner: string
        }
        Returns: Json
      }
      quarter_parts_within: {
        Args: { p_parts: string[]; p_scope: string[] }
        Returns: string[]
      }
      quarter_product_price_ok: { Args: { p_price: string }; Returns: boolean }
      quarter_product_work: { Args: { p_project: string }; Returns: number }
      quarter_reserve_app_build: {
        Args: {
          p_bundle: string
          p_by: string
          p_cap: number
          p_kind: string
          p_marked: boolean
          p_partner: string
          p_url: string
        }
        Returns: Json
      }
      quarter_save_owner_signature: {
        Args: { p_actor: string; p_signature: Json }
        Returns: Json
      }
      quarter_sign_agreement: {
        Args: {
          p_agent?: string
          p_body: Json
          p_email?: string
          p_hash: string
          p_ip?: string
          p_partner: string
          p_party: Json
          p_quarter: Json
          p_signature: Json
          p_user: string
          p_version: string
        }
        Returns: Json
      }
      quarter_standard_price: {
        Args: { p_scope: string[]; p_type: string }
        Returns: number
      }
      quarter_store_product_brief: {
        Args: {
          p_approved_at: string
          p_brief: Json
          p_brief_id: string
          p_partner: string
          p_schema: string
          p_version: number
          p_workspace: string
        }
        Returns: boolean
      }
      rails_admin_statement: {
        Args: { p_from?: string; p_to?: string }
        Returns: {
          currency: string
          fee: number
          partner_commission: number
          partner_fee_share: number
          partner_id: string
          partner_not_collected: number
          pending_count: number
          pending_fee: number
          pending_partner_share: number
          pending_platform_share: number
          platform_share: number
          tx_count: number
        }[]
      }
      rails_akawo_create: {
        Args: {
          p_amount: number
          p_customer: string
          p_days: number
          p_name: string
          p_partner: string
          p_today: string
        }
        Returns: Json
      }
      rails_akawo_due: {
        Args: { p_limit: number; p_today: string }
        Returns: {
          customer_id: string
          id: string
          partner_id: string
        }[]
      }
      rails_akawo_keep_due: {
        Args: {
          g: Omit<
            Database["public"]["Tables"]["rails_savings_goals"]["Row"],
            Database["public"]["Tables"]["rails_savings_goals"]["ComputedFields"]
          >
          p_today: string
        }
        Returns: boolean
      }
      rails_app_pass_hit: {
        Args: { p_hash: string; p_max: number }
        Returns: {
          id: string
          origin: string
          partner_id: string
          practice_id: string
          session_id: string
        }[]
      }
      rails_assistant_use: {
        Args: { p_max: number; p_session: string }
        Returns: boolean
      }
      rails_balance_move: {
        Args: { p_currency: string; p_delta: number; p_partner: string }
        Returns: number
      }
      rails_card_authorize: {
        Args: {
          p_amount: number
          p_auth: string
          p_details?: Json
          p_sudo_card: string
        }
        Returns: Json
      }
      rails_card_balance: { Args: { p_card: string }; Returns: number }
      rails_card_gateway_balance: {
        Args: { p_sudo_card: string }
        Returns: number
      }
      rails_card_load: {
        Args: { p_amount: number; p_card: string; p_ref: string }
        Returns: Json
      }
      rails_card_settle: {
        Args: {
          p_amount: number
          p_auth: string
          p_card: string
          p_event: string
          p_tx: string
        }
        Returns: Json
      }
      rails_card_unload: {
        Args: {
          p_amount: number
          p_card: string
          p_partner: string
          p_ref: string
        }
        Returns: Json
      }
      rails_claim_bank_fee: {
        Args: { p_partner: string; p_tx: string }
        Returns: Json
      }
      rails_close_wallet_transfer: {
        Args: {
          p_collected: boolean
          p_partner: string
          p_provider_ref: string
          p_status: string
          p_tx: string
        }
        Returns: Json
      }
      rails_close_wallet_withdrawal: {
        Args: { p_status: string; p_tx: string }
        Returns: Json
      }
      rails_code_attempt: {
        Args: { p_id: string; p_max: number }
        Returns: boolean
      }
      rails_connect_balances: {
        Args: { p_partner: string }
        Returns: {
          account_id: string
          available: number
          held: number
          paid_out: number
        }[]
      }
      rails_connect_close_payout: {
        Args: { p_payout: string; p_ref: string; p_status: string }
        Returns: {
          account_id: string
          account_name: string | null
          account_number: string
          amount: number
          bank_code: string
          batch_id: string | null
          checked_at: string
          created_at: string
          fee: number
          id: string
          idempotency_key: string
          note: string | null
          partner_id: string
          send: string
          status: string
          transaction_id: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "rails_connect_payouts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rails_connect_close_refund: {
        Args: { p_ref: string; p_refund: string; p_status: string }
        Returns: {
          account_name: string | null
          account_number: string
          amount: number
          bank_code: string
          checked_at: string
          created_at: string
          id: string
          idempotency_key: string
          partner_id: string
          payment_id: string
          reason: string | null
          send: string
          status: string
          transaction_id: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "rails_connect_refunds"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rails_connect_confirm: {
        Args: {
          p_amount: number
          p_paid_at: string
          p_payer: Json
          p_payment: string
          p_session: string
        }
        Returns: Json
      }
      rails_connect_dispute: {
        Args: {
          p_note: string
          p_open: boolean
          p_partner: string
          p_payment: string
        }
        Returns: {
          account_name: string | null
          account_number: string | null
          amount: number
          checked_at: string
          created_at: string
          dispute: Json | null
          expires_at: string | null
          fee: number
          hold_hours: number
          id: string
          idempotency_key: string
          link_id: string | null
          manual_release: boolean
          metadata: NonNullable<Json>
          paid_at: string | null
          partner_id: string
          payer: Json | null
          payer_note: NonNullable<Json>
          provider_account_id: string | null
          reference: string | null
          refunded: number
          release_at: string | null
          released_at: string | null
          session_id: string | null
          shares: NonNullable<Json>
          status: string
          transaction_id: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "rails_connect_payments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rails_connect_payment_event: {
        Args: {
          p: Omit<
            Database["public"]["Tables"]["rails_connect_payments"]["Row"],
            Database["public"]["Tables"]["rails_connect_payments"]["ComputedFields"]
          >
          p_type: string
        }
        Returns: Json
      }
      rails_connect_queue: {
        Args: {
          p_key: string
          p_partner: string
          p_payload: Json
          p_tx: string
        }
        Returns: undefined
      }
      rails_connect_release: {
        Args: { p_partner: string; p_payment: string }
        Returns: number
      }
      rails_connect_reserve_payout: {
        Args: {
          p_account: string
          p_account_name: string
          p_account_number: string
          p_amount: number
          p_bank_code: string
          p_batch: string
          p_fee: number
          p_key: string
          p_note: string
          p_partner: string
        }
        Returns: {
          account_id: string
          account_name: string | null
          account_number: string
          amount: number
          bank_code: string
          batch_id: string | null
          checked_at: string
          created_at: string
          fee: number
          id: string
          idempotency_key: string
          note: string | null
          partner_id: string
          send: string
          status: string
          transaction_id: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "rails_connect_payouts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rails_connect_reserve_refund: {
        Args: {
          p_account_name: string
          p_account_number: string
          p_amount: number
          p_bank_code: string
          p_key: string
          p_partner: string
          p_payment: string
          p_reason: string
        }
        Returns: {
          account_name: string | null
          account_number: string
          amount: number
          bank_code: string
          checked_at: string
          created_at: string
          id: string
          idempotency_key: string
          partner_id: string
          payment_id: string
          reason: string | null
          send: string
          status: string
          transaction_id: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "rails_connect_refunds"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rails_crypto_checkout_apply: {
        Args: { p_checkout: string }
        Returns: {
          address: string | null
          address_id: string | null
          amount: number | null
          checked_at: string
          coin: string
          created_at: string
          customer_id: string
          destination_tag: string | null
          expires_at: string
          id: string
          idempotency_key: string
          metadata: NonNullable<Json>
          network: string
          paid_at: string | null
          partner_id: string
          received: number
          reference: string | null
          sale_id: string | null
          settle: string
          settle_note: string | null
          status: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "rails_crypto_checkouts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rails_custard_refund: {
        Args: { p_cents: number; p_partner: string; p_ref: string }
        Returns: Json
      }
      rails_custard_spend: {
        Args: {
          p_charge: number
          p_cost_cents: number
          p_details: Json
          p_partner: string
          p_ref: string
        }
        Returns: Json
      }
      rails_enqueue_tx_event: { Args: { p_tx: string }; Returns: boolean }
      rails_identity_proved: { Args: { p_customer: string }; Returns: boolean }
      rails_key_hit: {
        Args: { p_key: string; p_limit: number }
        Returns: boolean
      }
      rails_key_reserve_spend: {
        Args: {
          p_amount: number
          p_cap: number
          p_key: string
          p_ref: string
          p_since: string
        }
        Returns: Json
      }
      rails_partner_credit_balance: {
        Args: { p_partner: string }
        Returns: number
      }
      rails_partner_credit_summary: {
        Args: { p_partner: string }
        Returns: {
          added: number
          balance: number
          used: number
          used_month: number
        }[]
      }
      rails_partner_earnings: {
        Args: { p_from?: string; p_partner: string; p_to?: string }
        Returns: {
          commission_share: number
          currency: string
          fee_share: number
          kind: string
          tx_count: number
          volume: number
        }[]
      }
      rails_partner_wallet: {
        Args: { p_partner: string }
        Returns: {
          available: number
          currency: string
          earned: number
          paid_out: number
          pending: number
        }[]
      }
      rails_partner_weeks: {
        Args: { p_partner: string }
        Returns: {
          currency: string
          kind: string
          partner_share: number
          tx_count: number
          week: number
        }[]
      }
      rails_pin_failed: {
        Args: { p_customer: string; p_lock_minutes: number; p_max: number }
        Returns: {
          failed_attempts: number
          locked_until: string
        }[]
      }
      rails_pooled_balance: { Args: { p_customer: string }; Returns: number }
      rails_referral_attach: {
        Args: { p_code: string; p_friend: string; p_partner: string }
        Returns: Json
      }
      rails_referral_code: {
        Args: { p_customer: string; p_partner: string }
        Returns: string
      }
      rails_release_unused_transfer_hold: {
        Args: { p_customer: string; p_key: string; p_partner: string }
        Returns: undefined
      }
      rails_remit_summary: { Args: { p_partner: string }; Returns: Json }
      rails_reserve_daily_transfer: {
        Args: {
          p_amount: number
          p_cap: number
          p_customer: string
          p_key: string
          p_partner: string
          p_since: string
        }
        Returns: Json
      }
      rails_reserve_partner_payout: {
        Args: {
          p_amount: number
          p_fee: number
          p_key: string
          p_partner: string
        }
        Returns: Json
      }
      rails_reserve_wallet_transfer: {
        Args: {
          p_amount: number
          p_cap: number
          p_fee: number
          p_from: string
          p_hash: string
          p_key: string
          p_narration: string
          p_partner: string
          p_route: string
          p_to: string
        }
        Returns: Json
      }
      rails_reserve_wallet_withdrawal: {
        Args: {
          p_amount: number
          p_customer: string
          p_day_cap: number
          p_details: Json
          p_fee: number
          p_hash: string
          p_key: string
          p_partner: string
          p_since: string
        }
        Returns: Json
      }
      rails_reward_auto_fund: { Args: { p_partner: string }; Returns: number }
      rails_reward_award: {
        Args: {
          prog: Omit<
            Database["public"]["Tables"]["rails_reward_programs"]["Row"],
            Database["public"]["Tables"]["rails_reward_programs"]["ComputedFields"]
          >
          t: Omit<
            Database["public"]["Tables"]["rails_transactions"]["Row"],
            Database["public"]["Tables"]["rails_transactions"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      rails_reward_balance: {
        Args: { p_customer: string }
        Returns: {
          available: number
          earned: number
          moved: number
          moving: number
          waiting: number
        }[]
      }
      rails_reward_card_cashback: {
        Args: {
          p_amount: number
          p_card: string
          p_customer: string
          p_partner: string
          p_ref: string
        }
        Returns: number
      }
      rails_reward_card_refund: {
        Args: {
          p_amount: number
          p_card: string
          p_customer: string
          p_partner: string
        }
        Returns: number
      }
      rails_reward_cashback_amount: {
        Args: {
          p_amount: number
          p_c: Omit<
            Database["public"]["Tables"]["rails_customers"]["Row"],
            Database["public"]["Tables"]["rails_customers"]["ComputedFields"]
          >
          p_cb: Json
          p_earned: number
          p_group: string
        }
        Returns: number
      }
      rails_reward_close_redemption: {
        Args: { p_details?: Json; p_id: string; p_status: string }
        Returns: {
          amount: number
          checked_at: string | null
          created_at: string
          customer_id: string
          destination: string
          details: NonNullable<Json>
          id: string
          idempotency_key: string
          partner_id: string
          send: string
          status: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "rails_reward_redemptions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rails_reward_confirm_funding: {
        Args: {
          p_amount: number
          p_funding: string
          p_paid_at: string
          p_session: string
        }
        Returns: {
          account_name: string | null
          account_number: string | null
          amount: number
          created_at: string
          dismissed_at: string | null
          expires_at: string | null
          fee: number
          id: string
          idempotency_key: string
          net: number
          paid_amount: number | null
          paid_at: string | null
          partner_id: string
          provider_account_id: string | null
          review_reason: string | null
          session_id: string | null
          source: string
          status: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "rails_reward_fundings"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rails_reward_event: {
        Args: { p_data: Json; p_partner: string; p_type: string }
        Returns: undefined
      }
      rails_reward_fund_from_earnings: {
        Args: { p_amount: number; p_key: string; p_partner: string }
        Returns: Json
      }
      rails_reward_group: { Args: { p_kind: string }; Returns: string }
      rails_reward_pool: {
        Args: { p_partner: string }
        Returns: {
          balance: number
          funded: number
          given: number
        }[]
      }
      rails_reward_promo_claim: {
        Args: { p_code: string; p_customer: string; p_partner: string }
        Returns: Json
      }
      rails_reward_redeem: {
        Args: { p_customer: string; p_key: string; p_partner: string }
        Returns: Json
      }
      rails_reward_reverse_tx: { Args: { p_tx: string }; Returns: undefined }
      rails_reward_stats: { Args: { p_partner: string }; Returns: Json }
      rails_savings_add: {
        Args: {
          p_amount: number
          p_balance: number
          p_customer: string
          p_goal: string
          p_key: string
          p_partner: string
          p_today: string
        }
        Returns: Json
      }
      rails_savings_auto_due: {
        Args: { p_limit: number; p_today: string }
        Returns: {
          customer_id: string
          due: number
          id: string
          partner_id: string
        }[]
      }
      rails_savings_behind: {
        Args: {
          g: Omit<
            Database["public"]["Tables"]["rails_savings_goals"]["Row"],
            Database["public"]["Tables"]["rails_savings_goals"]["ComputedFields"]
          >
          p_today: string
        }
        Returns: number
      }
      rails_savings_break_claim: {
        Args: {
          p_customer: string
          p_fee: number
          p_goal: string
          p_partner: string
          p_today: string
        }
        Returns: Json
      }
      rails_savings_break_close: {
        Args: {
          p_goal: string
          p_partner: string
          p_taken: boolean
          p_tx: string
        }
        Returns: Json
      }
      rails_savings_break_mark: {
        Args: { p_goal: string; p_tx: string }
        Returns: undefined
      }
      rails_savings_create: {
        Args: {
          p_amount: number
          p_customer: string
          p_every: string
          p_name: string
          p_partner: string
          p_release: string
          p_target: number
          p_today: string
        }
        Returns: Json
      }
      rails_savings_locked: { Args: { p_customer: string }; Returns: number }
      rails_savings_may: {
        Args: { p_customer: string; p_partner: string }
        Returns: string
      }
      rails_savings_mine: {
        Args: { p_customer: string; p_partner: string }
        Returns: Json
      }
      rails_savings_partner_goals: {
        Args: {
          p_limit: number
          p_offset: number
          p_partner: string
          p_today: string
        }
        Returns: Json
      }
      rails_savings_release: {
        Args: {
          p_customer: string
          p_goal: string
          p_partner: string
          p_today: string
        }
        Returns: Json
      }
      rails_savings_release_due: {
        Args: { p_limit: number; p_today: string }
        Returns: {
          customer_id: string
          partner_id: string
        }[]
      }
      rails_savings_set_auto: {
        Args: {
          p_customer: string
          p_goal: string
          p_on: boolean
          p_partner: string
        }
        Returns: Json
      }
      rails_savings_spend: {
        Args: {
          p_amount: number
          p_balance: number
          p_customer: string
          p_key: string
        }
        Returns: Json
      }
      rails_savings_wake_cards: {
        Args: { p_customer: string }
        Returns: {
          brand: string | null
          card_name: string | null
          created_at: string
          currency: string
          customer_id: string
          expiry_month: string | null
          expiry_year: string | null
          frozen_reason: string | null
          funding: string
          id: string
          idempotency_key: string
          masked_pan: string | null
          partner_id: string
          provider: string
          provider_card_id: string | null
          provider_reference: string | null
          status: string
          sudo_card_id: string
          type: string
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "rails_cards"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      rails_signup_bump: {
        Args: { p_field: string; p_id: string; p_max: number }
        Returns: boolean
      }
      rails_signup_reserve: {
        Args: {
          p_code_hash: string
          p_day_cap: number
          p_email: string
          p_expires: string
          p_hour_cap: number
          p_partner: string
          p_partner_cap: number
        }
        Returns: string
      }
      rails_support_post: {
        Args: {
          p_body: string
          p_customer: string
          p_key?: string
          p_partner: string
          p_sender: string
          p_staff?: string
          p_staff_name?: string
        }
        Returns: Json
      }
      rails_thrift_claim_payment: {
        Args: {
          p_customer: string
          p_group: string
          p_partner: string
          p_round: number
          p_today: string
        }
        Returns: Json
      }
      rails_thrift_create: {
        Args: {
          p_amount: number
          p_customer: string
          p_frequency: string
          p_name: string
          p_order: string
          p_partner: string
          p_slots: number
        }
        Returns: Json
      }
      rails_thrift_due: {
        Args: { p_frequency: string; p_round: number; p_start: string }
        Returns: string
      }
      rails_thrift_join: {
        Args: { p_code: string; p_customer: string; p_partner: string }
        Returns: Json
      }
      rails_thrift_leave: {
        Args: {
          p_customer: string
          p_group: string
          p_member: string
          p_partner: string
        }
        Returns: Json
      }
      rails_thrift_may: {
        Args: { p_customer: string; p_partner: string }
        Returns: string
      }
      rails_thrift_mine: {
        Args: { p_customer: string; p_partner: string; p_today: string }
        Returns: Json
      }
      rails_thrift_partner_group: {
        Args: { p_group: string; p_partner: string; p_today: string }
        Returns: Json
      }
      rails_thrift_partner_groups: {
        Args: {
          p_limit: number
          p_offset: number
          p_partner: string
          p_today: string
        }
        Returns: Json
      }
      rails_thrift_start: {
        Args: {
          p_customer: string
          p_group: string
          p_partner: string
          p_today: string
        }
        Returns: Json
      }
      rails_thrift_view: {
        Args: {
          p_customer: string
          p_group: string
          p_partner: string
          p_today: string
        }
        Returns: Json
      }
      rails_tx_commission_earned: {
        Args: {
          t: Omit<
            Database["public"]["Tables"]["rails_transactions"]["Row"],
            Database["public"]["Tables"]["rails_transactions"]["ComputedFields"]
          >
        }
        Returns: number
      }
      rails_tx_event_payload: {
        Args: {
          t: Omit<
            Database["public"]["Tables"]["rails_transactions"]["Row"],
            Database["public"]["Tables"]["rails_transactions"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      rails_tx_fee_earned: {
        Args: {
          t: Omit<
            Database["public"]["Tables"]["rails_transactions"]["Row"],
            Database["public"]["Tables"]["rails_transactions"]["ComputedFields"]
          >
        }
        Returns: number
      }
      rails_usd_balance: { Args: { p_customer: string }; Returns: number }
      rails_wallet_balance: { Args: { p_customer: string }; Returns: number }
      rails_wallet_cap: { Args: { p_customer: string }; Returns: number }
      rails_wallet_committed: { Args: { p_customer: string }; Returns: number }
      rails_wallet_settle_transfer: {
        Args: { p_cap: number; p_partner: string; p_to: string; p_tx: string }
        Returns: Json
      }
      rails_wallets_to_sweep: {
        Args: { p_limit: number }
        Returns: {
          customer_id: string
        }[]
      }
      read_email_batch: {
        Args: { batch_size: number; queue_name: string; vt: number }
        Returns: {
          message: Json
          msg_id: number
          read_ct: number
        }[]
      }
      reap_stalled_builds: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      reap_stalled_turns: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      record_page_view: {
        Args: {
          _country: string
          _path: string
          _project_id: string
          _referrer: string
          _user_agent: string
          _visitor_hash: string
        }
        Returns: undefined
      }
      refund_build_charge: {
        Args: { _build_id: string; _operation_id: string; _reason?: string }
        Returns: number
      }
      refund_credit: {
        Args: {
          _ledger_id: string
          _metadata?: Json
          _reason?: string
          _user_id: string
        }
        Returns: boolean
      }
      release_build_reservation: {
        Args: { _reason?: string; _turn_id: string }
        Returns: number
      }
      replace_project_files: {
        Args: {
          _check_base?: boolean
          _files: Json
          _project_id: string
          _turn_id?: string
        }
        Returns: number
      }
      reserve_build_credits: {
        Args: {
          _class?: string
          _estimate: number
          _estimate_basis?: string
          _headroom: number
          _turn_id: string
          _user_id: string
        }
        Returns: {
          available: number
          idempotent: boolean
          ok: boolean
          reserved: number
        }[]
      }
      restore_free_build_credits: {
        Args: { _amount: number; _spent_at: string; _user_id: string }
        Returns: undefined
      }
      runtime_apply_monthly_grant: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      runtime_cap_check: {
        Args: { _amount_cents: number; _project_id: string; _user_id: string }
        Returns: {
          ok: boolean
          reason: string
        }[]
      }
      set_operation_type: {
        Args: { _turn_id: string; _type: string }
        Returns: undefined
      }
      set_user_plan: {
        Args: {
          _current_period_end?: string
          _plan_code: string
          _stripe_customer_id?: string
          _stripe_subscription_id?: string
          _subscription_status?: string
          _user_id: string
        }
        Returns: undefined
      }
      settle_build_charge: {
        Args: {
          _amount: number
          _metadata?: Json
          _project_id?: string
          _reason?: string
          _turn_id?: string
          _user_id: string
        }
        Returns: {
          charged: number
          idempotent: boolean
          ledger_id: string
          shortfall: number
        }[]
      }
      spend_credit:
        | {
            Args: {
              _amount: number
              _metadata?: Json
              _operation_id?: string
              _project_id?: string
              _reason?: string
              _user_id: string
            }
            Returns: string
          }
        | {
            Args: {
              _metadata?: Json
              _project_id?: string
              _reason?: string
              _user_id: string
            }
            Returns: boolean
          }
      sync_builder_cron_secret: { Args: { _value: string }; Returns: undefined }
      waitlist_gen_code: { Args: Record<PropertyKey, never>; Returns: string }
      waitlist_status: {
        Args: { _token: string }
        Returns: {
          approved: boolean
          created_at: string
          email: string
          name: string
          queue_position: number
          referral_code: string
          referral_count: number
          total: number
        }[]
      }
    }
    Enums: {
      app_role: "admin" | "user"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "user"],
    },
  },
} as const
