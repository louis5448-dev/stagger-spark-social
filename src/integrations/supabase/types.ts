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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      activity_log: {
        Row: {
          created_at: string
          detail: Json | null
          id: string
          kind: string
          level: string
          message: string
          notify: boolean
          read: boolean
          run_id: string | null
          task_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: Json | null
          id?: string
          kind: string
          level?: string
          message: string
          notify?: boolean
          read?: boolean
          run_id?: string | null
          task_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          detail?: Json | null
          id?: string
          kind?: string
          level?: string
          message?: string
          notify?: boolean
          read?: boolean
          run_id?: string | null
          task_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      affiliate_accounts: {
        Row: {
          available: number
          code: string
          created_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          available?: number
          code?: string
          created_at?: string
          user_id: string
        }
        Update: {
          available?: number
          code?: string
          created_at?: string
          user_id?: string
        }
        Relationships: []
      }
      affiliate_commissions: {
        Row: {
          amount: number
          created_at: string
          deposit_amount: number
          deposit_id: string
          deposit_number: number
          id: string
          referrer_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          deposit_amount: number
          deposit_id: string
          deposit_number: number
          id?: string
          referrer_id: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          deposit_amount?: number
          deposit_id?: string
          deposit_number?: number
          id?: string
          referrer_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "affiliate_commissions_deposit_id_fkey"
            columns: ["deposit_id"]
            isOneToOne: true
            referencedRelation: "payment_deposits"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_commissions_referrer_id_fkey"
            columns: ["referrer_id"]
            isOneToOne: false
            referencedRelation: "affiliate_accounts"
            referencedColumns: ["user_id"]
          },
        ]
      }
      affiliate_referrals: {
        Row: {
          approved_count: number
          commission_total: number
          created_at: string
          deposit_total: number
          referrer_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          approved_count?: number
          commission_total?: number
          created_at?: string
          deposit_total?: number
          referrer_id: string
          user_id: string
        }
        Update: {
          approved_count?: number
          commission_total?: number
          created_at?: string
          deposit_total?: number
          referrer_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "affiliate_referrals_referrer_id_fkey"
            columns: ["referrer_id"]
            isOneToOne: false
            referencedRelation: "affiliate_accounts"
            referencedColumns: ["user_id"]
          },
        ]
      }
      affiliate_requests: {
        Row: {
          amount: number
          created_at: string
          id: string
          result_id: string | null
          upi_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id: string
          result_id?: string | null
          upi_id?: string | null
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          result_id?: string | null
          upi_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      affiliate_transfers: {
        Row: {
          amount: number
          created_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "affiliate_transfers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "affiliate_accounts"
            referencedColumns: ["user_id"]
          },
        ]
      }
      affiliate_withdrawals: {
        Row: {
          amount: number
          created_at: string
          id: string
          payout_reference: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          upi_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          payout_reference?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          upi_id: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          payout_reference?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          upi_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "affiliate_withdrawals_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "affiliate_accounts"
            referencedColumns: ["user_id"]
          },
        ]
      }
      copilot_messages: {
        Row: {
          created_at: string
          id: string
          parts: NonNullable<Json>
          role: string
          thread_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          parts: NonNullable<Json>
          role: string
          thread_id: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          parts?: NonNullable<Json>
          role?: string
          thread_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "copilot_messages_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "copilot_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      copilot_threads: {
        Row: {
          created_at: string
          id: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      currency_rates: {
        Row: {
          currency: string
          fetched_at: string
          inr_rate: number
          source_date: string
        }
        ComputedFields: never
        Insert: {
          currency: string
          fetched_at?: string
          inr_rate: number
          source_date: string
        }
        Update: {
          currency?: string
          fetched_at?: string
          inr_rate?: number
          source_date?: string
        }
        Relationships: []
      }
      customer_services: {
        Row: {
          cancel: boolean
          custom_comments: boolean
          id: string
          max_qty: number
          min_qty: number
          name: string
          platform: string
          refill: boolean
          sell_rate: number
        }
        ComputedFields: never
        Insert: {
          cancel?: boolean
          custom_comments?: boolean
          id: string
          max_qty: number
          min_qty: number
          name: string
          platform: string
          refill?: boolean
          sell_rate: number
        }
        Update: {
          cancel?: boolean
          custom_comments?: boolean
          id?: string
          max_qty?: number
          min_qty?: number
          name?: string
          platform?: string
          refill?: boolean
          sell_rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "customer_services_id_fkey"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "panel_services"
            referencedColumns: ["id"]
          },
        ]
      }
      panel_services: {
        Row: {
          cancel: boolean
          category: string
          customer_name: string | null
          id: string
          max_qty: number
          min_qty: number
          name: string
          panel_id: string
          platform: string | null
          pro_owned: boolean
          rate: number
          refill: boolean
          sell_rate: number | null
          service_id: string
          type: string | null
          updated_at: string
          user_id: string
          visible: boolean
        }
        ComputedFields: never
        Insert: {
          cancel?: boolean
          category?: string
          customer_name?: string | null
          id?: string
          max_qty?: number
          min_qty?: number
          name: string
          panel_id: string
          platform?: string | null
          pro_owned?: boolean
          rate?: number
          refill?: boolean
          sell_rate?: number | null
          service_id: string
          type?: string | null
          updated_at?: string
          user_id: string
          visible?: boolean
        }
        Update: {
          cancel?: boolean
          category?: string
          customer_name?: string | null
          id?: string
          max_qty?: number
          min_qty?: number
          name?: string
          panel_id?: string
          platform?: string | null
          pro_owned?: boolean
          rate?: number
          refill?: boolean
          sell_rate?: number | null
          service_id?: string
          type?: string | null
          updated_at?: string
          user_id?: string
          visible?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "panel_services_panel_id_fkey"
            columns: ["panel_id"]
            isOneToOne: false
            referencedRelation: "panels"
            referencedColumns: ["id"]
          },
        ]
      }
      panels: {
        Row: {
          api_adapter: Json | null
          api_format: string
          api_key_ciphertext: string
          api_url: string
          balance: number | null
          created_at: string
          currency: string | null
          id: string
          key_last4: string
          last_error: string | null
          last_synced_at: string | null
          name: string
          pro_owned: boolean
          service_count: number
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          api_adapter?: Json | null
          api_format?: string
          api_key_ciphertext: string
          api_url: string
          balance?: number | null
          created_at?: string
          currency?: string | null
          id?: string
          key_last4?: string
          last_error?: string | null
          last_synced_at?: string | null
          name: string
          pro_owned?: boolean
          service_count?: number
          status?: string
          user_id: string
        }
        Update: {
          api_adapter?: Json | null
          api_format?: string
          api_key_ciphertext?: string
          api_url?: string
          balance?: number | null
          created_at?: string
          currency?: string | null
          id?: string
          key_last4?: string
          last_error?: string | null
          last_synced_at?: string | null
          name?: string
          pro_owned?: boolean
          service_count?: number
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      payment_deposits: {
        Row: {
          amount: number
          created_at: string
          id: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          user_id: string
          utr: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          user_id: string
          utr: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          user_id?: string
          utr?: string
        }
        Relationships: []
      }
      pro_bundles: {
        Row: {
          created_at: string
          id: string
          items: NonNullable<Json>
          name: string
          platform: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          items?: NonNullable<Json>
          name: string
          platform?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          items?: NonNullable<Json>
          name?: string
          platform?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      reel_preflights: {
        Row: {
          actor_run_id: string | null
          created_at: string
          dataset_id: string | null
          id: string
          link: string
          snapshot: Json | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actor_run_id?: string | null
          created_at?: string
          dataset_id?: string | null
          id?: string
          link: string
          snapshot?: Json | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          actor_run_id?: string | null
          created_at?: string
          dataset_id?: string | null
          id?: string
          link?: string
          snapshot?: Json | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      runs: {
        Row: {
          attempts: number
          claimed_at: string | null
          comments: string | null
          dispatch_panel_id: string | null
          dispatch_service_id: string | null
          error: string | null
          id: string
          metric_id: string
          order_remains: number | null
          order_status: string | null
          panel_order_id: string | null
          planned_at: string
          quantity: number
          refunded_at: string | null
          sent_at: string | null
          seq: number
          status: string
          status_checked_at: string | null
          task_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          claimed_at?: string | null
          comments?: string | null
          dispatch_panel_id?: string | null
          dispatch_service_id?: string | null
          error?: string | null
          id?: string
          metric_id: string
          order_remains?: number | null
          order_status?: string | null
          panel_order_id?: string | null
          planned_at: string
          quantity: number
          refunded_at?: string | null
          sent_at?: string | null
          seq: number
          status?: string
          status_checked_at?: string | null
          task_id: string
          user_id: string
        }
        Update: {
          attempts?: number
          claimed_at?: string | null
          comments?: string | null
          dispatch_panel_id?: string | null
          dispatch_service_id?: string | null
          error?: string | null
          id?: string
          metric_id?: string
          order_remains?: number | null
          order_status?: string | null
          panel_order_id?: string | null
          planned_at?: string
          quantity?: number
          refunded_at?: string | null
          sent_at?: string | null
          seq?: number
          status?: string
          status_checked_at?: string | null
          task_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "runs_metric_id_fkey"
            columns: ["metric_id"]
            isOneToOne: false
            referencedRelation: "task_metrics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "runs_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      service_pool_members: {
        Row: {
          position: number
          retail_service_id: string
          wholesale_service_id: string
        }
        ComputedFields: never
        Insert: {
          position: number
          retail_service_id: string
          wholesale_service_id: string
        }
        Update: {
          position?: number
          retail_service_id?: string
          wholesale_service_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "service_pool_members_retail_service_id_fkey"
            columns: ["retail_service_id"]
            isOneToOne: false
            referencedRelation: "panel_services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_pool_members_wholesale_service_id_fkey"
            columns: ["wholesale_service_id"]
            isOneToOne: false
            referencedRelation: "panel_services"
            referencedColumns: ["id"]
          },
        ]
      }
      task_metrics: {
        Row: {
          backup_service_ids: string[]
          gap_variance: number
          id: string
          lag_minutes: number
          max_qty: number
          metric: string
          min_qty: number
          panel_id: string
          qty_variance: number
          retail_service_id: string | null
          runs_requested: number
          sell_rate: number | null
          service_id: string
          service_name: string | null
          task_id: string
          total: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          backup_service_ids?: string[]
          gap_variance?: number
          id?: string
          lag_minutes?: number
          max_qty: number
          metric: string
          min_qty: number
          panel_id: string
          qty_variance?: number
          retail_service_id?: string | null
          runs_requested: number
          sell_rate?: number | null
          service_id: string
          service_name?: string | null
          task_id: string
          total: number
          user_id: string
        }
        Update: {
          backup_service_ids?: string[]
          gap_variance?: number
          id?: string
          lag_minutes?: number
          max_qty?: number
          metric?: string
          min_qty?: number
          panel_id?: string
          qty_variance?: number
          retail_service_id?: string | null
          runs_requested?: number
          sell_rate?: number | null
          service_id?: string
          service_name?: string | null
          task_id?: string
          total?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_metrics_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      task_telemetry: {
        Row: {
          id: string
          likes: number | null
          observed_at: string
          task_id: string
          user_id: string
          views: number | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          likes?: number | null
          observed_at?: string
          task_id: string
          user_id: string
          views?: number | null
        }
        Update: {
          id?: string
          likes?: number | null
          observed_at?: string
          task_id?: string
          user_id?: string
          views?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "task_telemetry_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          ai_review: Json | null
          ai_review_revision: string | null
          ai_reviewed_at: string | null
          approved_at: string | null
          completed_at: string | null
          created_at: string
          curve: string
          duration_minutes: number
          id: string
          initial_count_at: string | null
          initial_likes: number | null
          initial_views: number | null
          layers: NonNullable<Json>
          link: string
          name: string
          naturalness: number | null
          pause_reason: string | null
          plan_note: string | null
          plan_revision: string
          plan_source: string | null
          price: number | null
          source: string
          start_at: string
          status: string
          telemetry_source: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ai_review?: Json | null
          ai_review_revision?: string | null
          ai_reviewed_at?: string | null
          approved_at?: string | null
          completed_at?: string | null
          created_at?: string
          curve: string
          duration_minutes: number
          id?: string
          initial_count_at?: string | null
          initial_likes?: number | null
          initial_views?: number | null
          layers?: NonNullable<Json>
          link: string
          name: string
          naturalness?: number | null
          pause_reason?: string | null
          plan_note?: string | null
          plan_revision?: string
          plan_source?: string | null
          price?: number | null
          source?: string
          start_at: string
          status?: string
          telemetry_source?: string | null
          user_id: string
        }
        Update: {
          ai_review?: Json | null
          ai_review_revision?: string | null
          ai_reviewed_at?: string | null
          approved_at?: string | null
          completed_at?: string | null
          created_at?: string
          curve?: string
          duration_minutes?: number
          id?: string
          initial_count_at?: string | null
          initial_likes?: number | null
          initial_views?: number | null
          layers?: NonNullable<Json>
          link?: string
          name?: string
          naturalness?: number | null
          pause_reason?: string | null
          plan_note?: string | null
          plan_revision?: string
          plan_source?: string | null
          price?: number | null
          source?: string
          start_at?: string
          status?: string
          telemetry_source?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_integrations: {
        Row: {
          token_ciphertext: string
          token_last4: string
          user_id: string
          verified_at: string
        }
        ComputedFields: never
        Insert: {
          token_ciphertext: string
          token_last4: string
          user_id: string
          verified_at?: string
        }
        Update: {
          token_ciphertext?: string
          token_last4?: string
          user_id?: string
          verified_at?: string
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
      user_settings: {
        Row: {
          auto_sync_hours: number
          default_markup: number
          gap_variance: number
          max_retries: number
          qty_variance: number
          quiet_end: number
          quiet_start: number
          timezone: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auto_sync_hours?: number
          default_markup?: number
          gap_variance?: number
          max_retries?: number
          qty_variance?: number
          quiet_end?: number
          quiet_start?: number
          timezone?: string
          user_id: string
        }
        Update: {
          auto_sync_hours?: number
          default_markup?: number
          gap_variance?: number
          max_retries?: number
          qty_variance?: number
          quiet_end?: number
          quiet_start?: number
          timezone?: string
          user_id?: string
        }
        Relationships: []
      }
      user_wallets: {
        Row: {
          balance: number
          is_pro: boolean
          is_suspended: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          balance?: number
          is_pro?: boolean
          is_suspended?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          balance?: number
          is_pro?: boolean
          is_suspended?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      wallet_transactions: {
        Row: {
          actor_id: string | null
          amount: number
          balance_after: number
          created_at: string
          id: string
          kind: string
          note: string | null
          task_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount: number
          balance_after: number
          created_at?: string
          id?: string
          kind: string
          note?: string | null
          task_id?: string | null
          user_id: string
        }
        Update: {
          actor_id?: string | null
          amount?: number
          balance_after?: number
          created_at?: string
          id?: string
          kind?: string
          note?: string | null
          task_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_apply_service_markup: {
        Args: { _markup: number; _panel_id: string; _user_id: string }
        Returns: number
      }
      admin_set_access: {
        Args: { _actor_id: string; _enabled: boolean; _target_id: string }
        Returns: boolean
      }
      admin_set_service_pool: {
        Args: { _actor_id: string; _members: string[]; _retail_id: string }
        Returns: undefined
      }
      affiliate_claim: { Args: { _code: string }; Returns: boolean }
      affiliate_dashboard: {
        Args: { _admin?: boolean; _page?: number }
        Returns: Json
      }
      affiliate_move: {
        Args: { _amount: number; _upi?: string }
        Returns: string
      }
      affiliate_move_request: {
        Args: { _amount: number; _request: string; _upi?: string }
        Returns: string
      }
      affiliate_review: {
        Args: { _id: string; _paid: boolean; _reference?: string }
        Returns: string
      }
      claim_due_runs: {
        Args: { lookahead_seconds: number; max_rows: number }
        Returns: {
          attempts: number
          claimed_at: string | null
          comments: string | null
          dispatch_panel_id: string | null
          dispatch_service_id: string | null
          error: string | null
          id: string
          metric_id: string
          order_remains: number | null
          order_status: string | null
          panel_order_id: string | null
          planned_at: string
          quantity: number
          refunded_at: string | null
          sent_at: string | null
          seq: number
          status: string
          status_checked_at: string | null
          task_id: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "runs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_reel_preflight: {
        Args: { _link: string; _user_id: string }
        Returns: string
      }
      claim_reel_refresh: {
        Args: { _link: string; _user_id: string }
        Returns: string
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      refund_run_remains: {
        Args: { _remains: number; _run_id: string }
        Returns: number
      }
      refund_task_unsent: { Args: { _task_id: string }; Returns: number }
      review_payment_deposit: {
        Args: { _actor_id: string; _approve: boolean; _id: string }
        Returns: string
      }
      service_engagement: { Args: { _name: string }; Returns: string }
      submit_payment_deposit: {
        Args: { _amount: number; _user_id: string; _utr: string }
        Returns: string
      }
      wallet_apply: {
        Args: {
          _actor_id?: string
          _amount: number
          _kind: string
          _note: string
          _task_id?: string
          _user_id: string
        }
        Returns: number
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
