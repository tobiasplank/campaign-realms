// GENERATED FILE - do not edit by hand.
// Source: the local Supabase schema (public), rendered by postgres-meta.
// Regenerate after every migration with `pnpm db:types` (scripts/gen-types.sh),
// never from the production database. Domain types (roles, modules, ...)
// live in ./database.types.ts.

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      account_devices: {
        Row: {
          device_hash: string
          first_seen_at: string
          id: string
          last_seen_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          device_hash: string
          first_seen_at?: string
          id?: string
          last_seen_at?: string
          user_id: string
        }
        Update: {
          device_hash?: string
          first_seen_at?: string
          id?: string
          last_seen_at?: string
          user_id?: string
        }
        Relationships: []
      }
      account_events: {
        Row: {
          browser: string | null
          country: string | null
          created_at: string
          event: string
          id: string
          system: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          browser?: string | null
          country?: string | null
          created_at?: string
          event: string
          id?: string
          system?: string | null
          user_id: string
        }
        Update: {
          browser?: string | null
          country?: string | null
          created_at?: string
          event?: string
          id?: string
          system?: string | null
          user_id?: string
        }
        Relationships: []
      }
      admin_audit_logs: {
        Row: {
          action: string
          admin_id: string | null
          created_at: string
          id: string
          ip_address: string | null
          metadata: NonNullable<Json>
          target_id: string | null
          target_type: string
        }
        ComputedFields: never
        Insert: {
          action: string
          admin_id?: string | null
          created_at?: string
          id?: string
          ip_address?: string | null
          metadata?: NonNullable<Json>
          target_id?: string | null
          target_type: string
        }
        Update: {
          action?: string
          admin_id?: string | null
          created_at?: string
          id?: string
          ip_address?: string | null
          metadata?: NonNullable<Json>
          target_id?: string | null
          target_type?: string
        }
        Relationships: []
      }
      backgrounds: {
        Row: {
          created_at: string
          data: NonNullable<Json>
          description: NonNullable<Json>
          id: string
          name: NonNullable<Json>
          ruleset: string
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data?: NonNullable<Json>
          description?: NonNullable<Json>
          id?: string
          name: NonNullable<Json>
          ruleset?: string
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          data?: NonNullable<Json>
          description?: NonNullable<Json>
          id?: string
          name?: NonNullable<Json>
          ruleset?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      bug_reports: {
        Row: {
          admin_note: string | null
          code: string
          comment: string
          created_at: string
          errors: NonNullable<Json>
          id: string
          locale: string
          message: string
          route: string
          stack: string
          status: string
          updated_at: string
          user_agent: string
          version: string
        }
        ComputedFields: never
        Insert: {
          admin_note?: string | null
          code?: string
          comment?: string
          created_at?: string
          errors?: NonNullable<Json>
          id?: string
          locale?: string
          message?: string
          route?: string
          stack?: string
          status?: string
          updated_at?: string
          user_agent?: string
          version?: string
        }
        Update: {
          admin_note?: string | null
          code?: string
          comment?: string
          created_at?: string
          errors?: NonNullable<Json>
          id?: string
          locale?: string
          message?: string
          route?: string
          stack?: string
          status?: string
          updated_at?: string
          user_agent?: string
          version?: string
        }
        Relationships: []
      }
      campaign_assistant_consents: {
        Row: {
          campaign_id: string
          created_at: string
          id: string
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          created_at?: string
          id?: string
          user_id?: string
          version: number
        }
        Update: {
          campaign_id?: string
          created_at?: string
          id?: string
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "campaign_assistant_consents_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_content: {
        Row: {
          author_id: string | null
          campaign_id: string
          ciphertext: string
          created_at: string
          creator_id: string | null
          id: string
          iv: string
          key_version: number
          kind: string
          rekey_required: boolean
          revision: number
          signature: string
          updated_at: string
          visibility: string
          withheld: boolean
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          campaign_id: string
          ciphertext: string
          created_at?: string
          creator_id?: string | null
          id?: string
          iv: string
          key_version: number
          kind: string
          rekey_required?: boolean
          revision: number
          signature: string
          updated_at?: string
          visibility: string
          withheld?: boolean
        }
        Update: {
          author_id?: string | null
          campaign_id?: string
          ciphertext?: string
          created_at?: string
          creator_id?: string | null
          id?: string
          iv?: string
          key_version?: number
          kind?: string
          rekey_required?: boolean
          revision?: number
          signature?: string
          updated_at?: string
          visibility?: string
          withheld?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "campaign_content_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_content_key_grants: {
        Row: {
          campaign_id: string
          campaign_key_version: number | null
          content_id: string
          created_at: string
          id: string
          key_version: number
          recipient_id: string
          recipient_kind: string
          wrapped_key: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          campaign_key_version?: number | null
          content_id: string
          created_at?: string
          id?: string
          key_version: number
          recipient_id: string
          recipient_kind: string
          wrapped_key: string
        }
        Update: {
          campaign_id?: string
          campaign_key_version?: number | null
          content_id?: string
          created_at?: string
          id?: string
          key_version?: number
          recipient_id?: string
          recipient_kind?: string
          wrapped_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_content_key_grants_content_id_campaign_id_fkey"
            columns: ["content_id", "campaign_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id", "campaign_id"]
          },
        ]
      }
      campaign_content_revisions: {
        Row: {
          author_id: string | null
          campaign_id: string
          ciphertext: string
          content_id: string
          iv: string
          key_version: number
          revision: number
          saved_at: string
          signature: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          campaign_id: string
          ciphertext: string
          content_id: string
          iv: string
          key_version: number
          revision: number
          saved_at: string
          signature: string
          visibility: string
        }
        Update: {
          author_id?: string | null
          campaign_id?: string
          ciphertext?: string
          content_id?: string
          iv?: string
          key_version?: number
          revision?: number
          saved_at?: string
          signature?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_content_revisions_content_id_campaign_id_fkey"
            columns: ["content_id", "campaign_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id", "campaign_id"]
          },
        ]
      }
      campaign_crown_requests: {
        Row: {
          absent_days: number
          asked_at: string
          campaign_id: string
          due_at: string
          ended_at: string | null
          id: string
          kind: string
          mailed_at: string | null
          outcome: string | null
          requester_id: string
        }
        ComputedFields: never
        Insert: {
          absent_days: number
          asked_at?: string
          campaign_id: string
          due_at: string
          ended_at?: string | null
          id?: string
          kind: string
          mailed_at?: string | null
          outcome?: string | null
          requester_id: string
        }
        Update: {
          absent_days?: number
          asked_at?: string
          campaign_id?: string
          due_at?: string
          ended_at?: string | null
          id?: string
          kind?: string
          mailed_at?: string | null
          outcome?: string | null
          requester_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_crown_requests_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_document_seals: {
        Row: {
          broken_at: string | null
          broken_by: string | null
          campaign_id: string
          sealed_at: string
          text_id: string
        }
        ComputedFields: never
        Insert: {
          broken_at?: string | null
          broken_by?: string | null
          campaign_id: string
          sealed_at?: string
          text_id: string
        }
        Update: {
          broken_at?: string | null
          broken_by?: string | null
          campaign_id?: string
          sealed_at?: string
          text_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_document_seals_broken_by_fkey"
            columns: ["broken_by"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_document_seals_text_id_campaign_id_fkey"
            columns: ["text_id", "campaign_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id", "campaign_id"]
          },
        ]
      }
      campaign_document_steps: {
        Row: {
          campaign_id: string
          document_id: string
          place_id: string | null
          step_by: string | null
          stepped_at: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          document_id: string
          place_id?: string | null
          step_by?: string | null
          stepped_at?: string
        }
        Update: {
          campaign_id?: string
          document_id?: string
          place_id?: string | null
          step_by?: string | null
          stepped_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_document_steps_document_id_campaign_id_fkey"
            columns: ["document_id", "campaign_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id", "campaign_id"]
          },
          {
            foreignKeyName: "campaign_document_steps_place_id_fkey"
            columns: ["place_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_document_steps_step_by_fkey"
            columns: ["step_by"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_encounter_bookings: {
        Row: {
          booked_seq: number
          campaign_id: string
          character_id: string
          created_at: string
          encounter_id: string
          handed_over_at: string | null
          request_id: string | null
        }
        ComputedFields: never
        Insert: {
          booked_seq?: number
          campaign_id: string
          character_id: string
          created_at?: string
          encounter_id: string
          handed_over_at?: string | null
          request_id?: string | null
        }
        Update: {
          booked_seq?: number
          campaign_id?: string
          character_id?: string
          created_at?: string
          encounter_id?: string
          handed_over_at?: string | null
          request_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "campaign_encounter_bookings_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_encounter_bookings_character_id_fkey"
            columns: ["character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_encounter_bookings_encounter_id_fkey"
            columns: ["encounter_id"]
            referencedRelation: "campaign_encounters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_encounter_bookings_request_id_fkey"
            columns: ["request_id"]
            referencedRelation: "character_play_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_encounter_event_copies: {
        Row: {
          author_id: string | null
          campaign_id: string
          ciphertext: string | null
          created_at: string
          encounter_id: string
          event_id: string
          id: string
          iv: string | null
          key_version: number
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          campaign_id: string
          ciphertext?: string | null
          created_at?: string
          encounter_id: string
          event_id: string
          id?: string
          iv?: string | null
          key_version: number
        }
        Update: {
          author_id?: string | null
          campaign_id?: string
          ciphertext?: string | null
          created_at?: string
          encounter_id?: string
          event_id?: string
          id?: string
          iv?: string | null
          key_version?: number
        }
        Relationships: [
          {
            foreignKeyName: "campaign_encounter_event_copies_author_id_fkey"
            columns: ["author_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_encounter_event_copies_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_encounter_event_copies_encounter_id_fkey"
            columns: ["encounter_id"]
            referencedRelation: "campaign_encounters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_encounter_event_copies_event_id_fkey"
            columns: ["event_id"]
            referencedRelation: "campaign_encounter_events"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_encounter_events: {
        Row: {
          author_id: string | null
          campaign_id: string
          ciphertext: string
          created_at: string
          encounter_id: string
          former_author: string | null
          id: string
          iv: string
          key_version: number
          scope: string
          seq: number
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          campaign_id: string
          ciphertext: string
          created_at?: string
          encounter_id: string
          former_author?: string | null
          id?: string
          iv: string
          key_version: number
          scope: string
          seq: number
        }
        Update: {
          author_id?: string | null
          campaign_id?: string
          ciphertext?: string
          created_at?: string
          encounter_id?: string
          former_author?: string | null
          id?: string
          iv?: string
          key_version?: number
          scope?: string
          seq?: number
        }
        Relationships: [
          {
            foreignKeyName: "campaign_encounter_events_author_id_fkey"
            columns: ["author_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_encounter_events_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_encounter_events_encounter_id_fkey"
            columns: ["encounter_id"]
            referencedRelation: "campaign_encounters"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_encounter_loot: {
        Row: {
          campaign_id: string
          distributed_at: string
          distribution_id: string
          encounter_id: string
          skipped: boolean
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          distributed_at?: string
          distribution_id: string
          encounter_id: string
          skipped?: boolean
        }
        Update: {
          campaign_id?: string
          distributed_at?: string
          distribution_id?: string
          encounter_id?: string
          skipped?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "campaign_encounter_loot_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_encounter_loot_encounter_id_fkey"
            columns: ["encounter_id"]
            referencedRelation: "campaign_encounters"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_encounter_pauses: {
        Row: {
          campaign_id: string
          dm_ids: string[]
          encounter_id: string
          owners: NonNullable<Json>
          paused_at: string
          resumed_at: string | null
          seq: number
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          dm_ids: string[]
          encounter_id: string
          owners: NonNullable<Json>
          paused_at?: string
          resumed_at?: string | null
          seq: number
        }
        Update: {
          campaign_id?: string
          dm_ids?: string[]
          encounter_id?: string
          owners?: NonNullable<Json>
          paused_at?: string
          resumed_at?: string | null
          seq?: number
        }
        Relationships: [
          {
            foreignKeyName: "campaign_encounter_pauses_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_encounter_pauses_encounter_id_fkey"
            columns: ["encounter_id"]
            referencedRelation: "campaign_encounters"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_encounters: {
        Row: {
          campaign_id: string
          ended_at: string | null
          id: string
          last_seq: number
          paused_at: string | null
          started_at: string
          started_by: string | null
          status: string
          tracks_bookings: boolean
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          ended_at?: string | null
          id?: string
          last_seq?: number
          paused_at?: string | null
          started_at?: string
          started_by?: string | null
          status?: string
          tracks_bookings?: boolean
        }
        Update: {
          campaign_id?: string
          ended_at?: string | null
          id?: string
          last_seq?: number
          paused_at?: string | null
          started_at?: string
          started_by?: string | null
          status?: string
          tracks_bookings?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "campaign_encounters_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_encounters_started_by_fkey"
            columns: ["started_by"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_inactive_characters: {
        Row: {
          campaign_id: string
          character_id: string
          since: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          character_id: string
          since?: string
        }
        Update: {
          campaign_id?: string
          character_id?: string
          since?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_inactive_characters_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_inactive_characters_character_id_fkey"
            columns: ["character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_inventory_entries: {
        Row: {
          author_id: string | null
          author_role: string
          campaign_id: string
          check_state: string | null
          checked_at: string | null
          checked_by: string | null
          ciphertext: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          distribution_id: string | null
          dm_key_version: number
          dm_wrap_broken: boolean
          dm_wrapped_key: string
          former_author: string | null
          former_decider: boolean
          id: string
          is_request: boolean
          iv: string
          party_id: string | null
          reader_key_version: number
          shop_id: string | null
          signature: string
          status: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          author_role?: string
          campaign_id: string
          check_state?: string | null
          checked_at?: string | null
          checked_by?: string | null
          ciphertext: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          distribution_id?: string | null
          dm_key_version: number
          dm_wrap_broken?: boolean
          dm_wrapped_key: string
          former_author?: string | null
          former_decider?: boolean
          id?: string
          is_request?: boolean
          iv: string
          party_id?: string | null
          reader_key_version: number
          shop_id?: string | null
          signature: string
          status?: string
        }
        Update: {
          author_id?: string | null
          author_role?: string
          campaign_id?: string
          check_state?: string | null
          checked_at?: string | null
          checked_by?: string | null
          ciphertext?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          distribution_id?: string | null
          dm_key_version?: number
          dm_wrap_broken?: boolean
          dm_wrapped_key?: string
          former_author?: string | null
          former_decider?: boolean
          id?: string
          is_request?: boolean
          iv?: string
          party_id?: string | null
          reader_key_version?: number
          shop_id?: string | null
          signature?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_inventory_entries_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_inventory_entries_party_id_fkey"
            columns: ["party_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_inventory_entries_shop_id_fkey"
            columns: ["shop_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_inventory_parties: {
        Row: {
          campaign_id: string
          character_id: string | null
          confirmed_at: string | null
          entry_id: string
          id: string
          must_confirm: boolean
          party_id: string | null
          recipient_id: string
          wrap_anew: boolean
          wrapped_key: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          character_id?: string | null
          confirmed_at?: string | null
          entry_id: string
          id?: string
          must_confirm?: boolean
          party_id?: string | null
          recipient_id: string
          wrap_anew?: boolean
          wrapped_key: string
        }
        Update: {
          campaign_id?: string
          character_id?: string | null
          confirmed_at?: string | null
          entry_id?: string
          id?: string
          must_confirm?: boolean
          party_id?: string | null
          recipient_id?: string
          wrap_anew?: boolean
          wrapped_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_inventory_parties_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_inventory_parties_character_id_fkey"
            columns: ["character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_inventory_parties_entry_id_fkey"
            columns: ["entry_id"]
            referencedRelation: "campaign_inventory_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_inventory_parties_party_fk"
            columns: ["party_id", "campaign_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id", "campaign_id"]
          },
        ]
      }
      campaign_invites: {
        Row: {
          campaign_id: string
          code: string
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          max_uses: number | null
          revoked_at: string | null
          role: string
          use_count: number
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          code?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          max_uses?: number | null
          revoked_at?: string | null
          role?: string
          use_count?: number
        }
        Update: {
          campaign_id?: string
          code?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          max_uses?: number | null
          revoked_at?: string | null
          role?: string
          use_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "campaign_invites_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_journal_private: {
        Row: {
          campaign_id: string
          ciphertext: string
          created_at: string
          id: string
          iv: string
          kind: string
          left_at: string | null
          revision: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          ciphertext: string
          created_at?: string
          id?: string
          iv: string
          kind?: string
          left_at?: string | null
          revision?: number
          updated_at?: string
          user_id?: string
        }
        Update: {
          campaign_id?: string
          ciphertext?: string
          created_at?: string
          id?: string
          iv?: string
          kind?: string
          left_at?: string | null
          revision?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_journal_private_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_keys: {
        Row: {
          broken_at: string | null
          campaign_id: string
          created_at: string
          distributed_by: string | null
          id: string
          key_kind: string
          key_version: number
          user_id: string
          wrapped_key: string
        }
        ComputedFields: never
        Insert: {
          broken_at?: string | null
          campaign_id: string
          created_at?: string
          distributed_by?: string | null
          id?: string
          key_kind?: string
          key_version?: number
          user_id: string
          wrapped_key: string
        }
        Update: {
          broken_at?: string | null
          campaign_id?: string
          created_at?: string
          distributed_by?: string | null
          id?: string
          key_kind?: string
          key_version?: number
          user_id?: string
          wrapped_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_keys_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_logs: {
        Row: {
          actor_id: string | null
          campaign_id: string
          category: string
          category_rank: number | null
          character_id: string | null
          content_id: string | null
          created_at: string
          encounter_id: string | null
          encrypted_details: string | null
          event: string
          id: string
          iv: string | null
          key_version: number | null
          severity: string
          severity_rank: number | null
          subject_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          campaign_id: string
          category: string
          category_rank?: never
          character_id?: string | null
          content_id?: string | null
          created_at?: string
          encounter_id?: string | null
          encrypted_details?: string | null
          event: string
          id?: string
          iv?: string | null
          key_version?: number | null
          severity: string
          severity_rank?: never
          subject_user_id?: string | null
        }
        Update: {
          actor_id?: string | null
          campaign_id?: string
          category?: string
          category_rank?: never
          character_id?: string | null
          content_id?: string | null
          created_at?: string
          encounter_id?: string | null
          encrypted_details?: string | null
          event?: string
          id?: string
          iv?: string | null
          key_version?: number | null
          severity?: string
          severity_rank?: never
          subject_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "campaign_logs_actor_id_fkey"
            columns: ["actor_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_logs_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_logs_character_id_fkey"
            columns: ["character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_logs_content_id_fkey"
            columns: ["content_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_logs_encounter_id_fkey"
            columns: ["encounter_id"]
            referencedRelation: "campaign_encounters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_logs_subject_user_id_fkey"
            columns: ["subject_user_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_map_boards: {
        Row: {
          author_id: string | null
          campaign_id: string
          ciphertext: string
          id: string
          iv: string
          map_id: string
          revision: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          campaign_id: string
          ciphertext: string
          id: string
          iv: string
          map_id: string
          revision: number
          updated_at?: string
        }
        Update: {
          author_id?: string | null
          campaign_id?: string
          ciphertext?: string
          id?: string
          iv?: string
          map_id?: string
          revision?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_map_boards_author_id_fkey"
            columns: ["author_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_map_boards_id_campaign_id_fkey"
            columns: ["id", "campaign_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id", "campaign_id"]
          },
        ]
      }
      campaign_map_copies: {
        Row: {
          campaign_id: string
          ciphertext: string
          copied_at: string
          copied_by: string | null
          copy_id: string
          drawing_id: string
          iv: string
          revision: number
          slot: number
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          ciphertext: string
          copied_at?: string
          copied_by?: string | null
          copy_id: string
          drawing_id: string
          iv: string
          revision: number
          slot: number
        }
        Update: {
          campaign_id?: string
          ciphertext?: string
          copied_at?: string
          copied_by?: string | null
          copy_id?: string
          drawing_id?: string
          iv?: string
          revision?: number
          slot?: number
        }
        Relationships: [
          {
            foreignKeyName: "campaign_map_copies_copied_by_fkey"
            columns: ["copied_by"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_map_copies_drawing_id_campaign_id_fkey"
            columns: ["drawing_id", "campaign_id"]
            referencedRelation: "campaign_map_drawings"
            referencedColumns: ["id", "campaign_id"]
          },
        ]
      }
      campaign_map_drawings: {
        Row: {
          campaign_id: string
          created_at: string
          id: string
          map_id: string | null
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          created_at?: string
          id: string
          map_id?: string | null
        }
        Update: {
          campaign_id?: string
          created_at?: string
          id?: string
          map_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "campaign_map_drawings_id_campaign_id_fkey"
            columns: ["id", "campaign_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id", "campaign_id"]
          },
          {
            foreignKeyName: "campaign_map_drawings_map_id_campaign_id_fkey"
            columns: ["map_id", "campaign_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id", "campaign_id"]
          },
        ]
      }
      campaign_map_figures: {
        Row: {
          campaign_id: string
          ciphertext: string
          iv: string
          key_number: number
          revision: number
          sheet_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          ciphertext: string
          iv: string
          key_number?: number
          revision: number
          sheet_id: string
          updated_at?: string
        }
        Update: {
          campaign_id?: string
          ciphertext?: string
          iv?: string
          key_number?: number
          revision?: number
          sheet_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_map_figures_sheet_id_campaign_id_fkey"
            columns: ["sheet_id", "campaign_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id", "campaign_id"]
          },
        ]
      }
      campaign_map_fogs: {
        Row: {
          author_id: string | null
          campaign_id: string
          ciphertext: string
          figures_revision: number | null
          files: string[]
          group_key: string
          iv: string
          map_id: string
          revision: number
          updated_at: string
          view_id: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          campaign_id: string
          ciphertext: string
          figures_revision?: number | null
          files?: string[]
          group_key: string
          iv: string
          map_id: string
          revision: number
          updated_at?: string
          view_id: string
        }
        Update: {
          author_id?: string | null
          campaign_id?: string
          ciphertext?: string
          figures_revision?: number | null
          files?: string[]
          group_key?: string
          iv?: string
          map_id?: string
          revision?: number
          updated_at?: string
          view_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_map_fogs_author_id_fkey"
            columns: ["author_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_map_fogs_view_id_campaign_id_fkey"
            columns: ["view_id", "campaign_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id", "campaign_id"]
          },
        ]
      }
      campaign_map_moves: {
        Row: {
          campaign_id: string
          character_id: string
          ciphertext: string
          iv: string
          key_number: number
          move_id: string
          moved_at: string
          sheet_id: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          character_id: string
          ciphertext: string
          iv: string
          key_number?: number
          move_id?: string
          moved_at?: string
          sheet_id: string
        }
        Update: {
          campaign_id?: string
          character_id?: string
          ciphertext?: string
          iv?: string
          key_number?: number
          move_id?: string
          moved_at?: string
          sheet_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_map_moves_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_map_moves_character_id_fkey"
            columns: ["character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_map_moves_sheet_id_fkey"
            columns: ["sheet_id"]
            referencedRelation: "campaign_map_figures"
            referencedColumns: ["sheet_id"]
          },
        ]
      }
      campaign_map_pieces: {
        Row: {
          author_id: string | null
          campaign_id: string
          ciphertext: string
          drawing_id: string
          iv: string
          revision: number
          slot: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          campaign_id: string
          ciphertext: string
          drawing_id: string
          iv: string
          revision: number
          slot: number
          updated_at?: string
        }
        Update: {
          author_id?: string | null
          campaign_id?: string
          ciphertext?: string
          drawing_id?: string
          iv?: string
          revision?: number
          slot?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_map_pieces_author_id_fkey"
            columns: ["author_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_map_pieces_drawing_id_campaign_id_fkey"
            columns: ["drawing_id", "campaign_id"]
            referencedRelation: "campaign_map_drawings"
            referencedColumns: ["id", "campaign_id"]
          },
        ]
      }
      campaign_map_usage: {
        Row: {
          bytes: number
          campaign_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bytes?: number
          campaign_id: string
          updated_at?: string
        }
        Update: {
          bytes?: number
          campaign_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_map_usage_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_map_views: {
        Row: {
          campaign_id: string
          ciphertext: string
          id: string
          iv: string
          revision: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          ciphertext: string
          id: string
          iv: string
          revision: number
          updated_at?: string
        }
        Update: {
          campaign_id?: string
          ciphertext?: string
          id?: string
          iv?: string
          revision?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_map_views_id_campaign_id_fkey"
            columns: ["id", "campaign_id"]
            referencedRelation: "campaign_map_fogs"
            referencedColumns: ["view_id", "campaign_id"]
          },
        ]
      }
      campaign_member_visits: {
        Row: {
          campaign_id: string
          previous_seen_at: string | null
          read_at: string | null
          read_log_ids: string[]
          seen_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          previous_seen_at?: string | null
          read_at?: string | null
          read_log_ids?: string[]
          seen_at?: string
          user_id: string
        }
        Update: {
          campaign_id?: string
          previous_seen_at?: string | null
          read_at?: string | null
          read_log_ids?: string[]
          seen_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_member_visits_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_members: {
        Row: {
          campaign_id: string
          id: string
          joined_at: string
          log_notify_level: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          id?: string
          joined_at?: string
          log_notify_level?: string
          role: string
          user_id: string
        }
        Update: {
          campaign_id?: string
          id?: string
          joined_at?: string
          log_notify_level?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_members_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_messages: {
        Row: {
          campaign_id: string
          created_at: string | null
          encrypted_content: string
          id: string
          iv: string
          key_version: number
          message_type: string | null
          sender_id: string
          session_id: string | null
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          created_at?: string | null
          encrypted_content: string
          id?: string
          iv: string
          key_version: number
          message_type?: string | null
          sender_id: string
          session_id?: string | null
        }
        Update: {
          campaign_id?: string
          created_at?: string | null
          encrypted_content?: string
          id?: string
          iv?: string
          key_version?: number
          message_type?: string | null
          sender_id?: string
          session_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "campaign_messages_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_messages_session_id_fkey"
            columns: ["session_id"]
            referencedRelation: "campaign_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_npcs: {
        Row: {
          campaign_id: string
          character_id: string
          combat: string
          controller_can_play: boolean
          controller_id: string | null
          created_at: string
          revealed: boolean
          story_checked: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          character_id: string
          combat?: string
          controller_can_play?: boolean
          controller_id?: string | null
          created_at?: string
          revealed?: boolean
          story_checked?: boolean
          updated_at?: string
        }
        Update: {
          campaign_id?: string
          character_id?: string
          combat?: string
          controller_can_play?: boolean
          controller_id?: string | null
          created_at?: string
          revealed?: boolean
          story_checked?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_npcs_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_npcs_character_id_fkey"
            columns: ["character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_party_members: {
        Row: {
          campaign_id: string
          character_id: string
          created_at: string
          party_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          character_id: string
          created_at?: string
          party_id: string
          status?: string
        }
        Update: {
          campaign_id?: string
          character_id?: string
          created_at?: string
          party_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_party_members_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_party_members_character_id_fkey"
            columns: ["character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_party_members_party_id_campaign_id_fkey"
            columns: ["party_id", "campaign_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id", "campaign_id"]
          },
        ]
      }
      campaign_party_settings: {
        Row: {
          campaign_id: string
          deputy_character_id: string | null
          inactive_since: string | null
          leader_character_id: string | null
          leader_since: string | null
          leader_source: string | null
          party_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          deputy_character_id?: string | null
          inactive_since?: string | null
          leader_character_id?: string | null
          leader_since?: string | null
          leader_source?: string | null
          party_id: string
          updated_at?: string
        }
        Update: {
          campaign_id?: string
          deputy_character_id?: string | null
          inactive_since?: string | null
          leader_character_id?: string | null
          leader_since?: string | null
          leader_source?: string | null
          party_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_party_settings_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_party_settings_deputy_character_id_fkey"
            columns: ["deputy_character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_party_settings_leader_character_id_fkey"
            columns: ["leader_character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_party_settings_party_id_campaign_id_fkey"
            columns: ["party_id", "campaign_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id", "campaign_id"]
          },
        ]
      }
      campaign_party_votes: {
        Row: {
          campaign_id: string
          choice_character_id: string | null
          party_id: string
          updated_at: string
          voter_character_id: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          choice_character_id?: string | null
          party_id: string
          updated_at?: string
          voter_character_id: string
        }
        Update: {
          campaign_id?: string
          choice_character_id?: string | null
          party_id?: string
          updated_at?: string
          voter_character_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_party_votes_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_party_votes_party_id_choice_character_id_fkey"
            columns: ["party_id", "choice_character_id"]
            referencedRelation: "campaign_party_members"
            referencedColumns: ["party_id", "character_id"]
          },
          {
            foreignKeyName: "campaign_party_votes_party_id_voter_character_id_fkey"
            columns: ["party_id", "voter_character_id"]
            referencedRelation: "campaign_party_members"
            referencedColumns: ["party_id", "character_id"]
          },
        ]
      }
      campaign_quest_acceptances: {
        Row: {
          accepted_by: string | null
          campaign_id: string
          character_id: string | null
          created_at: string
          party_id: string | null
          quest_id: string
        }
        ComputedFields: never
        Insert: {
          accepted_by?: string | null
          campaign_id: string
          character_id?: string | null
          created_at?: string
          party_id?: string | null
          quest_id: string
        }
        Update: {
          accepted_by?: string | null
          campaign_id?: string
          character_id?: string | null
          created_at?: string
          party_id?: string | null
          quest_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_quest_acceptances_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_quest_acceptances_character_id_fkey"
            columns: ["character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_quest_acceptances_party_id_campaign_id_fkey"
            columns: ["party_id", "campaign_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id", "campaign_id"]
          },
          {
            foreignKeyName: "campaign_quest_acceptances_quest_id_campaign_id_fkey"
            columns: ["quest_id", "campaign_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id", "campaign_id"]
          },
        ]
      }
      campaign_rest_characters: {
        Row: {
          campaign_id: string
          character_id: string
          ciphertext: string | null
          iv: string | null
          key_version: number | null
          rest_id: string
          state: string
          taken_at: string | null
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          character_id: string
          ciphertext?: string | null
          iv?: string | null
          key_version?: number | null
          rest_id: string
          state: string
          taken_at?: string | null
        }
        Update: {
          campaign_id?: string
          character_id?: string
          ciphertext?: string | null
          iv?: string | null
          key_version?: number | null
          rest_id?: string
          state?: string
          taken_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "campaign_rest_characters_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_rest_characters_character_id_fkey"
            columns: ["character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_rest_characters_rest_id_fkey"
            columns: ["rest_id"]
            referencedRelation: "campaign_rests"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_rests: {
        Row: {
          campaign_id: string
          ciphertext: string
          created_at: string
          created_by: string | null
          id: string
          iv: string
          key_version: number
          revision: number
          started_at: string | null
          status: string
          terms: number
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          ciphertext: string
          created_at?: string
          created_by?: string | null
          id: string
          iv: string
          key_version: number
          revision?: number
          started_at?: string | null
          status?: string
          terms?: number
        }
        Update: {
          campaign_id?: string
          ciphertext?: string
          created_at?: string
          created_by?: string | null
          id?: string
          iv?: string
          key_version?: number
          revision?: number
          started_at?: string | null
          status?: string
          terms?: number
        }
        Relationships: [
          {
            foreignKeyName: "campaign_rests_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_sessions: {
        Row: {
          backfilled: boolean
          campaign_id: string
          ended_at: string | null
          id: string
          plan_folder_id: string | null
          planned_end_at: string | null
          started_at: string
        }
        ComputedFields: never
        Insert: {
          backfilled?: boolean
          campaign_id: string
          ended_at?: string | null
          id?: string
          plan_folder_id?: string | null
          planned_end_at?: string | null
          started_at?: string
        }
        Update: {
          backfilled?: boolean
          campaign_id?: string
          ended_at?: string | null
          id?: string
          plan_folder_id?: string | null
          planned_end_at?: string | null
          started_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_sessions_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_sessions_plan_folder_id_fkey"
            columns: ["plan_folder_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_storage_counts: {
        Row: {
          campaign_id: string
          changes: number
          party_id: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          changes?: number
          party_id: string
        }
        Update: {
          campaign_id?: string
          changes?: number
          party_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_storage_counts_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_storage_counts_party_id_campaign_id_fkey"
            columns: ["party_id", "campaign_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id", "campaign_id"]
          },
        ]
      }
      campaign_trades: {
        Row: {
          campaign_id: string
          changed_by_side: string
          created_at: string
          created_by: string | null
          distribution_id: string
          from_character_id: string
          from_confirmed: boolean
          id: string
          status: string
          to_character_id: string
          to_confirmed: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          changed_by_side: string
          created_at?: string
          created_by?: string | null
          distribution_id: string
          from_character_id: string
          from_confirmed?: boolean
          id?: string
          status?: string
          to_character_id: string
          to_confirmed?: boolean
          updated_at?: string
        }
        Update: {
          campaign_id?: string
          changed_by_side?: string
          created_at?: string
          created_by?: string | null
          distribution_id?: string
          from_character_id?: string
          from_confirmed?: boolean
          id?: string
          status?: string
          to_character_id?: string
          to_confirmed?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_trades_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_trades_from_character_id_fkey"
            columns: ["from_character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_trades_to_character_id_fkey"
            columns: ["to_character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
        ]
      }
      campaigns: {
        Row: {
          campaign_key_check: string | null
          campaign_key_rotation_required: boolean
          campaign_key_version: number
          character_rules: NonNullable<Json>
          created_at: string
          deputy_owner_id: string | null
          description: string | null
          dm_key_check: string | null
          dm_key_rotation_required: boolean
          dm_key_version: number
          dm_public_key_mlkem: string | null
          dm_public_key_x25519: string | null
          ending_tried_at: string | null
          fallback_banner: string
          id: string
          is_archived: boolean
          is_suspended: boolean
          languages: string[]
          log_retention_days: number
          log_retention_mode: string
          log_retention_sessions: number
          message_retention_days: number
          message_retention_mode: string
          message_retention_sessions: number
          module_settings: NonNullable<Json>
          modules: NonNullable<Json>
          owner_id: string
          ownerless_since: string | null
          protected_until: string | null
          public_id: string
          suspension_reason: string | null
          thumbnail_crops: NonNullable<Json>
          thumbnail_url: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          campaign_key_check?: string | null
          campaign_key_rotation_required?: boolean
          campaign_key_version?: number
          character_rules?: NonNullable<Json>
          created_at?: string
          deputy_owner_id?: string | null
          description?: string | null
          dm_key_check?: string | null
          dm_key_rotation_required?: boolean
          dm_key_version?: number
          dm_public_key_mlkem?: string | null
          dm_public_key_x25519?: string | null
          ending_tried_at?: string | null
          fallback_banner?: string
          id?: string
          is_archived?: boolean
          is_suspended?: boolean
          languages?: string[]
          log_retention_days?: number
          log_retention_mode?: string
          log_retention_sessions?: number
          message_retention_days?: number
          message_retention_mode?: string
          message_retention_sessions?: number
          module_settings?: NonNullable<Json>
          modules?: NonNullable<Json>
          owner_id: string
          ownerless_since?: string | null
          protected_until?: string | null
          public_id?: string
          suspension_reason?: string | null
          thumbnail_crops?: NonNullable<Json>
          thumbnail_url?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          campaign_key_check?: string | null
          campaign_key_rotation_required?: boolean
          campaign_key_version?: number
          character_rules?: NonNullable<Json>
          created_at?: string
          deputy_owner_id?: string | null
          description?: string | null
          dm_key_check?: string | null
          dm_key_rotation_required?: boolean
          dm_key_version?: number
          dm_public_key_mlkem?: string | null
          dm_public_key_x25519?: string | null
          ending_tried_at?: string | null
          fallback_banner?: string
          id?: string
          is_archived?: boolean
          is_suspended?: boolean
          languages?: string[]
          log_retention_days?: number
          log_retention_mode?: string
          log_retention_sessions?: number
          message_retention_days?: number
          message_retention_mode?: string
          message_retention_sessions?: number
          module_settings?: NonNullable<Json>
          modules?: NonNullable<Json>
          owner_id?: string
          ownerless_since?: string | null
          protected_until?: string | null
          public_id?: string
          suspension_reason?: string | null
          thumbnail_crops?: NonNullable<Json>
          thumbnail_url?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      character_approvals: {
        Row: {
          approved_at: string
          approver_id: string | null
          campaign_id: string
          character_id: string
          id: string
          key_version: number
          revision: number
          sheet_hash: string
          signature: string
          snapshot: string
          snapshot_iv: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string
          approver_id?: string | null
          campaign_id: string
          character_id: string
          id?: string
          key_version: number
          revision: number
          sheet_hash: string
          signature: string
          snapshot: string
          snapshot_iv: string
        }
        Update: {
          approved_at?: string
          approver_id?: string | null
          campaign_id?: string
          character_id?: string
          id?: string
          key_version?: number
          revision?: number
          sheet_hash?: string
          signature?: string
          snapshot?: string
          snapshot_iv?: string
        }
        Relationships: [
          {
            foreignKeyName: "character_approvals_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "character_approvals_character_id_fkey"
            columns: ["character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
        ]
      }
      character_checkpoint_sections: {
        Row: {
          checkpoint_id: string
          ciphertext: string
          iv: string
          key_version: number
          owner_id: string
          owner_signature: string
          revision: number
          section: string
        }
        ComputedFields: never
        Insert: {
          checkpoint_id: string
          ciphertext: string
          iv: string
          key_version: number
          owner_id: string
          owner_signature: string
          revision: number
          section: string
        }
        Update: {
          checkpoint_id?: string
          ciphertext?: string
          iv?: string
          key_version?: number
          owner_id?: string
          owner_signature?: string
          revision?: number
          section?: string
        }
        Relationships: [
          {
            foreignKeyName: "character_checkpoint_sections_checkpoint_id_fkey"
            columns: ["checkpoint_id"]
            referencedRelation: "character_checkpoints"
            referencedColumns: ["id"]
          },
        ]
      }
      character_checkpoints: {
        Row: {
          character_id: string
          created_at: string
          id: string
          owner_id: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          character_id: string
          created_at?: string
          id?: string
          owner_id: string
          reason: string
        }
        Update: {
          character_id?: string
          created_at?: string
          id?: string
          owner_id?: string
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "character_checkpoints_character_id_owner_id_fkey"
            columns: ["character_id", "owner_id"]
            referencedRelation: "characters"
            referencedColumns: ["id", "owner_id"]
          },
        ]
      }
      character_edits: {
        Row: {
          author_id: string
          campaign_id: string
          character_id: string
          ciphertext: string
          created_at: string
          dm_key_version: number
          dm_wrapped_key: string
          id: string
          iv: string
          owner_wrapped_key: string
          revision: number
          sheet_hash: string | null
          sheet_revision: number | null
          sheet_signature: string | null
          signature: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          campaign_id: string
          character_id: string
          ciphertext: string
          created_at?: string
          dm_key_version: number
          dm_wrapped_key: string
          id?: string
          iv: string
          owner_wrapped_key: string
          revision?: number
          sheet_hash?: string | null
          sheet_revision?: number | null
          sheet_signature?: string | null
          signature: string
          updated_at?: string
        }
        Update: {
          author_id?: string
          campaign_id?: string
          character_id?: string
          ciphertext?: string
          created_at?: string
          dm_key_version?: number
          dm_wrapped_key?: string
          id?: string
          iv?: string
          owner_wrapped_key?: string
          revision?: number
          sheet_hash?: string | null
          sheet_revision?: number | null
          sheet_signature?: string | null
          signature?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "character_edits_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "character_edits_character_id_fkey"
            columns: ["character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
        ]
      }
      character_key_grants: {
        Row: {
          campaign_key_version: number | null
          character_id: string
          created_at: string
          id: string
          key_version: number
          owner_id: string
          recipient_id: string
          recipient_kind: string
          section: string
          wrapped_key: string
        }
        ComputedFields: never
        Insert: {
          campaign_key_version?: number | null
          character_id: string
          created_at?: string
          id?: string
          key_version: number
          owner_id: string
          recipient_id: string
          recipient_kind: string
          section: string
          wrapped_key: string
        }
        Update: {
          campaign_key_version?: number | null
          character_id?: string
          created_at?: string
          id?: string
          key_version?: number
          owner_id?: string
          recipient_id?: string
          recipient_kind?: string
          section?: string
          wrapped_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "character_key_grants_character_id_owner_id_fkey"
            columns: ["character_id", "owner_id"]
            referencedRelation: "characters"
            referencedColumns: ["id", "owner_id"]
          },
        ]
      }
      character_play_outcomes: {
        Row: {
          applied: boolean
          campaign_id: string
          character_id: string
          finished_at: string
          request_id: string
          sender_id: string
        }
        ComputedFields: never
        Insert: {
          applied: boolean
          campaign_id: string
          character_id: string
          finished_at?: string
          request_id: string
          sender_id: string
        }
        Update: {
          applied?: boolean
          campaign_id?: string
          character_id?: string
          finished_at?: string
          request_id?: string
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "character_play_outcomes_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "character_play_outcomes_character_id_fkey"
            columns: ["character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
        ]
      }
      character_play_requests: {
        Row: {
          campaign_id: string
          character_id: string
          ciphertext: string
          created_at: string
          id: string
          iv: string
          key_version: number
          kind: string
          sender_id: string | null
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          character_id: string
          ciphertext: string
          created_at?: string
          id?: string
          iv: string
          key_version: number
          kind: string
          sender_id?: string | null
        }
        Update: {
          campaign_id?: string
          character_id?: string
          ciphertext?: string
          created_at?: string
          id?: string
          iv?: string
          key_version?: number
          kind?: string
          sender_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "character_play_requests_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "character_play_requests_character_id_fkey"
            columns: ["character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
        ]
      }
      character_proposals: {
        Row: {
          answers_seen_at: string | null
          author_id: string | null
          campaign_id: string
          character_id: string
          created_at: string
          dm_ciphertext: string
          dm_iv: string
          dm_key_version: number
          dm_signature: string
          dm_wrapped_key: string
          id: string
          owner_wrapped_key: string
          player_ciphertext: string | null
          player_iv: string | null
          player_revision: number
          player_signature: string | null
          revision: number
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          answers_seen_at?: string | null
          author_id?: string | null
          campaign_id: string
          character_id: string
          created_at?: string
          dm_ciphertext: string
          dm_iv: string
          dm_key_version: number
          dm_signature: string
          dm_wrapped_key: string
          id?: string
          owner_wrapped_key: string
          player_ciphertext?: string | null
          player_iv?: string | null
          player_revision?: number
          player_signature?: string | null
          revision?: number
          status?: string
          updated_at?: string
        }
        Update: {
          answers_seen_at?: string | null
          author_id?: string | null
          campaign_id?: string
          character_id?: string
          created_at?: string
          dm_ciphertext?: string
          dm_iv?: string
          dm_key_version?: number
          dm_signature?: string
          dm_wrapped_key?: string
          id?: string
          owner_wrapped_key?: string
          player_ciphertext?: string | null
          player_iv?: string | null
          player_revision?: number
          player_signature?: string | null
          revision?: number
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "character_proposals_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "character_proposals_character_id_fkey"
            columns: ["character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
        ]
      }
      character_repair_offers: {
        Row: {
          answer_ciphertext: string | null
          answer_iv: string | null
          answered_at: string | null
          campaign_id: string
          character_id: string
          ciphertext: string
          created_at: string
          id: string
          iv: string
          key_version: number
          release: string | null
          released_at: string | null
          sender_id: string | null
        }
        ComputedFields: never
        Insert: {
          answer_ciphertext?: string | null
          answer_iv?: string | null
          answered_at?: string | null
          campaign_id: string
          character_id: string
          ciphertext: string
          created_at?: string
          id?: string
          iv: string
          key_version: number
          release?: string | null
          released_at?: string | null
          sender_id?: string | null
        }
        Update: {
          answer_ciphertext?: string | null
          answer_iv?: string | null
          answered_at?: string | null
          campaign_id?: string
          character_id?: string
          ciphertext?: string
          created_at?: string
          id?: string
          iv?: string
          key_version?: number
          release?: string | null
          released_at?: string | null
          sender_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "character_repair_offers_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "character_repair_offers_character_id_fkey"
            columns: ["character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
        ]
      }
      character_sections: {
        Row: {
          character_id: string
          ciphertext: string
          iv: string
          key_version: number
          owner_id: string
          owner_signature: string
          revision: number
          section: string
          signed_by: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          character_id: string
          ciphertext: string
          iv: string
          key_version: number
          owner_id: string
          owner_signature: string
          revision: number
          section: string
          signed_by?: string | null
          updated_at?: string
        }
        Update: {
          character_id?: string
          ciphertext?: string
          iv?: string
          key_version?: number
          owner_id?: string
          owner_signature?: string
          revision?: number
          section?: string
          signed_by?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "character_sections_character_id_owner_id_fkey"
            columns: ["character_id", "owner_id"]
            referencedRelation: "characters"
            referencedColumns: ["id", "owner_id"]
          },
        ]
      }
      characters: {
        Row: {
          campaign_id: string | null
          created_at: string
          handover_from: string | null
          id: string
          key_version: number
          kind: string
          owner_id: string
          public_id: string
          rekey_required: boolean
          reserve_campaign_id: string | null
          revision: number
          ruleset: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          campaign_id?: string | null
          created_at?: string
          handover_from?: string | null
          id?: string
          key_version?: number
          kind?: string
          owner_id: string
          public_id?: string
          rekey_required?: boolean
          reserve_campaign_id?: string | null
          revision?: number
          ruleset?: string
          status?: string
          updated_at?: string
        }
        Update: {
          campaign_id?: string | null
          created_at?: string
          handover_from?: string | null
          id?: string
          key_version?: number
          kind?: string
          owner_id?: string
          public_id?: string
          rekey_required?: boolean
          reserve_campaign_id?: string | null
          revision?: number
          ruleset?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "characters_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "characters_reserve_campaign_id_fkey"
            columns: ["reserve_campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      classes: {
        Row: {
          created_at: string
          data: NonNullable<Json>
          description: NonNullable<Json>
          id: string
          name: NonNullable<Json>
          ruleset: string
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data?: NonNullable<Json>
          description?: NonNullable<Json>
          id?: string
          name: NonNullable<Json>
          ruleset?: string
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          data?: NonNullable<Json>
          description?: NonNullable<Json>
          id?: string
          name?: NonNullable<Json>
          ruleset?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      confirmed_sessions: {
        Row: {
          browser: string | null
          confirmed_at: string
          country: string | null
          described: boolean
          method: string
          ran_out_at: string | null
          session_id: string
          stays: boolean
          system: string | null
          used_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          browser?: string | null
          confirmed_at?: string
          country?: string | null
          described?: boolean
          method: string
          ran_out_at?: string | null
          session_id: string
          stays?: boolean
          system?: string | null
          used_at?: string | null
          user_id: string
        }
        Update: {
          browser?: string | null
          confirmed_at?: string
          country?: string | null
          described?: boolean
          method?: string
          ran_out_at?: string | null
          session_id?: string
          stays?: boolean
          system?: string | null
          used_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      feats: {
        Row: {
          category: string
          created_at: string
          data: NonNullable<Json>
          description: NonNullable<Json>
          id: string
          name: NonNullable<Json>
          ruleset: string
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category: string
          created_at?: string
          data?: NonNullable<Json>
          description?: NonNullable<Json>
          id?: string
          name: NonNullable<Json>
          ruleset?: string
          slug: string
          updated_at?: string
        }
        Update: {
          category?: string
          created_at?: string
          data?: NonNullable<Json>
          description?: NonNullable<Json>
          id?: string
          name?: NonNullable<Json>
          ruleset?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      feedback_reports: {
        Row: {
          admin_note: string | null
          contact: string | null
          created_at: string
          id: string
          kind: string
          message: string
          status: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          admin_note?: string | null
          contact?: string | null
          created_at?: string
          id?: string
          kind: string
          message: string
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          admin_note?: string | null
          contact?: string | null
          created_at?: string
          id?: string
          kind?: string
          message?: string
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      former_member_origins: {
        Row: {
          approval_id: string | null
          campaign_id: string | null
          character_id: string | null
          checked_at: string
          confirmed_at: string | null
          confirmed_by: string | null
          content_id: string | null
          entry_id: string | null
          id: string
          message_hash: string | null
          revision: number | null
          section: string | null
          signature: string | null
          state: string
        }
        ComputedFields: never
        Insert: {
          approval_id?: string | null
          campaign_id?: string | null
          character_id?: string | null
          checked_at?: string
          confirmed_at?: string | null
          confirmed_by?: string | null
          content_id?: string | null
          entry_id?: string | null
          id?: string
          message_hash?: string | null
          revision?: number | null
          section?: string | null
          signature?: string | null
          state: string
        }
        Update: {
          approval_id?: string | null
          campaign_id?: string | null
          character_id?: string | null
          checked_at?: string
          confirmed_at?: string | null
          confirmed_by?: string | null
          content_id?: string | null
          entry_id?: string | null
          id?: string
          message_hash?: string | null
          revision?: number | null
          section?: string | null
          signature?: string | null
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "former_member_origins_approval_id_fkey"
            columns: ["approval_id"]
            referencedRelation: "character_approvals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "former_member_origins_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "former_member_origins_character_id_fkey"
            columns: ["character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "former_member_origins_content_id_fkey"
            columns: ["content_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "former_member_origins_entry_id_fkey"
            columns: ["entry_id"]
            referencedRelation: "campaign_inventory_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      items: {
        Row: {
          category: string
          created_at: string
          data: NonNullable<Json>
          description: NonNullable<Json>
          id: string
          name: NonNullable<Json>
          ruleset: string
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category: string
          created_at?: string
          data?: NonNullable<Json>
          description?: NonNullable<Json>
          id?: string
          name: NonNullable<Json>
          ruleset?: string
          slug: string
          updated_at?: string
        }
        Update: {
          category?: string
          created_at?: string
          data?: NonNullable<Json>
          description?: NonNullable<Json>
          id?: string
          name?: NonNullable<Json>
          ruleset?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      job_runs: {
        Row: {
          finished_at: string
          job: string
        }
        ComputedFields: never
        Insert: {
          finished_at?: string
          job: string
        }
        Update: {
          finished_at?: string
          job?: string
        }
        Relationships: []
      }
      languages: {
        Row: {
          created_at: string
          data: NonNullable<Json>
          description: NonNullable<Json>
          id: string
          name: NonNullable<Json>
          ruleset: string
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data?: NonNullable<Json>
          description?: NonNullable<Json>
          id?: string
          name: NonNullable<Json>
          ruleset?: string
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          data?: NonNullable<Json>
          description?: NonNullable<Json>
          id?: string
          name?: NonNullable<Json>
          ruleset?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      mail_code_pauses: {
        Row: {
          ended_at: string | null
          ends_at: string
          id: string
          started_at: string
          started_by: string
        }
        ComputedFields: never
        Insert: {
          ended_at?: string | null
          ends_at?: string
          id?: string
          started_at?: string
          started_by: string
        }
        Update: {
          ended_at?: string | null
          ends_at?: string
          id?: string
          started_at?: string
          started_by?: string
        }
        Relationships: []
      }
      media_objects: {
        Row: {
          bucket_id: string
          byte_size: number
          content_id: string | null
          created_at: string
          id: string
          object_path: string
          status: string
          subject_id: string
          subject_type: string
          unused_since: string | null
          updated_at: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          bucket_id: string
          byte_size: number
          content_id?: string | null
          created_at?: string
          id?: string
          object_path: string
          status?: string
          subject_id: string
          subject_type: string
          unused_since?: string | null
          updated_at?: string
          uploaded_by?: string | null
        }
        Update: {
          bucket_id?: string
          byte_size?: number
          content_id?: string | null
          created_at?: string
          id?: string
          object_path?: string
          status?: string
          subject_id?: string
          subject_type?: string
          unused_since?: string | null
          updated_at?: string
          uploaded_by?: string | null
        }
        Relationships: []
      }
      media_removals: {
        Row: {
          bucket_id: string
          object_path: string
          queued_at: string
        }
        ComputedFields: never
        Insert: {
          bucket_id: string
          object_path: string
          queued_at?: string
        }
        Update: {
          bucket_id?: string
          object_path?: string
          queued_at?: string
        }
        Relationships: []
      }
      monsters: {
        Row: {
          challenge_rating: number
          created_at: string
          data: NonNullable<Json>
          description: NonNullable<Json>
          id: string
          name: NonNullable<Json>
          ruleset: string
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          challenge_rating: number
          created_at?: string
          data?: NonNullable<Json>
          description?: NonNullable<Json>
          id?: string
          name: NonNullable<Json>
          ruleset?: string
          slug: string
          updated_at?: string
        }
        Update: {
          challenge_rating?: number
          created_at?: string
          data?: NonNullable<Json>
          description?: NonNullable<Json>
          id?: string
          name?: NonNullable<Json>
          ruleset?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          actor_id: string | null
          campaign_id: string
          character_id: string | null
          created_at: string
          id: string
          kind: string
          read_at: string | null
          subject_key: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          campaign_id: string
          character_id?: string | null
          created_at?: string
          id?: string
          kind: string
          read_at?: string | null
          subject_key: string
          user_id: string
        }
        Update: {
          actor_id?: string | null
          campaign_id?: string
          character_id?: string | null
          created_at?: string
          id?: string
          kind?: string
          read_at?: string | null
          subject_key?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_actor_id_fkey"
            columns: ["actor_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_character_id_fkey"
            columns: ["character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      password_seed_challenges: {
        Row: {
          attempts: number
          created_at: string
          expires_at: string
          id: string
          identifier_hash: string
          secret_hash: string
          used_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          expires_at: string
          id?: string
          identifier_hash: string
          secret_hash: string
          used_at?: string | null
          user_id?: string | null
        }
        Update: {
          attempts?: number
          created_at?: string
          expires_at?: string
          id?: string
          identifier_hash?: string
          secret_hash?: string
          used_at?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      plan_limits: {
        Row: {
          campaign_map_bytes: number
          campaign_media_bytes: number
          campaign_text_bytes: number
          max_campaign_seats: number
          max_owned_campaigns: number
          max_owned_characters: number
          max_reserve_characters: number
          max_revisions_per_item: number
          max_rows_per_subject: number
          plan: string
          user_media_bytes: number
          user_text_bytes: number
        }
        ComputedFields: never
        Insert: {
          campaign_map_bytes?: number
          campaign_media_bytes: number
          campaign_text_bytes: number
          max_campaign_seats?: number
          max_owned_campaigns: number
          max_owned_characters?: number
          max_reserve_characters?: number
          max_revisions_per_item: number
          max_rows_per_subject: number
          plan: string
          user_media_bytes: number
          user_text_bytes: number
        }
        Update: {
          campaign_map_bytes?: number
          campaign_media_bytes?: number
          campaign_text_bytes?: number
          max_campaign_seats?: number
          max_owned_campaigns?: number
          max_owned_characters?: number
          max_reserve_characters?: number
          max_revisions_per_item?: number
          max_rows_per_subject?: number
          plan?: string
          user_media_bytes?: number
          user_text_bytes?: number
        }
        Relationships: []
      }
      premade_characters: {
        Row: {
          build: NonNullable<Json>
          created_at: string
          id: string
          name: NonNullable<Json>
          slug: string
          sort_order: number
          story: NonNullable<Json>
          summary: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          build: NonNullable<Json>
          created_at?: string
          id?: string
          name: NonNullable<Json>
          slug: string
          sort_order?: number
          story?: NonNullable<Json>
          summary: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          build?: NonNullable<Json>
          created_at?: string
          id?: string
          name?: NonNullable<Json>
          slug?: string
          sort_order?: number
          story?: NonNullable<Json>
          summary?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          closing_begun_at: string | null
          closing_kept_at: string | null
          closing_kept_told: boolean
          closing_since: string | null
          closing_tried_at: string | null
          created_at: string
          deleted_at: string | null
          display_name: string | null
          id: string
          is_admin: boolean | null
          is_banned: boolean | null
          key_version: number | null
          last_password_change: string | null
          mfa_enabled: boolean | null
          public_key_ed25519: string | null
          public_key_mldsa: string | null
          public_key_mlkem: string | null
          public_key_x25519: string | null
          updated_at: string
          username: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          closing_begun_at?: string | null
          closing_kept_at?: string | null
          closing_kept_told?: boolean
          closing_since?: string | null
          closing_tried_at?: string | null
          created_at?: string
          deleted_at?: string | null
          display_name?: string | null
          id: string
          is_admin?: boolean | null
          is_banned?: boolean | null
          key_version?: number | null
          last_password_change?: string | null
          mfa_enabled?: boolean | null
          public_key_ed25519?: string | null
          public_key_mldsa?: string | null
          public_key_mlkem?: string | null
          public_key_x25519?: string | null
          updated_at?: string
          username: string
        }
        Update: {
          avatar_url?: string | null
          closing_begun_at?: string | null
          closing_kept_at?: string | null
          closing_kept_told?: boolean
          closing_since?: string | null
          closing_tried_at?: string | null
          created_at?: string
          deleted_at?: string | null
          display_name?: string | null
          id?: string
          is_admin?: boolean | null
          is_banned?: boolean | null
          key_version?: number | null
          last_password_change?: string | null
          mfa_enabled?: boolean | null
          public_key_ed25519?: string | null
          public_key_mldsa?: string | null
          public_key_mlkem?: string | null
          public_key_x25519?: string | null
          updated_at?: string
          username?: string
        }
        Relationships: []
      }
      registration_invite_uses: {
        Row: {
          invite_id: string
          used_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          invite_id: string
          used_at?: string
          user_id: string
        }
        Update: {
          invite_id?: string
          used_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "registration_invite_uses_invite_id_fkey"
            columns: ["invite_id"]
            referencedRelation: "registration_invites"
            referencedColumns: ["id"]
          },
        ]
      }
      registration_invites: {
        Row: {
          campaign_invite_id: string | null
          code: string
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          max_uses: number | null
          note: string | null
          revoked_at: string | null
          use_count: number
        }
        ComputedFields: never
        Insert: {
          campaign_invite_id?: string | null
          code?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          max_uses?: number | null
          note?: string | null
          revoked_at?: string | null
          use_count?: number
        }
        Update: {
          campaign_invite_id?: string | null
          code?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          max_uses?: number | null
          note?: string | null
          revoked_at?: string | null
          use_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "registration_invites_campaign_invite_id_fkey"
            columns: ["campaign_invite_id"]
            referencedRelation: "campaign_invites"
            referencedColumns: ["id"]
          },
        ]
      }
      release_notes: {
        Row: {
          created_at: string
          draft: Json | null
          id: string
          published: Json | null
          published_at: string | null
          revision: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          draft?: Json | null
          id: string
          published?: Json | null
          published_at?: string | null
          revision?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          draft?: Json | null
          id?: string
          published?: Json | null
          published_at?: string | null
          revision?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      sign_in_attempts: {
        Row: {
          code_hashes: string[]
          created_at: string
          finished_at: string | null
          id: string
          known_device: boolean
          mailed_at: string[]
          needs: string
          sealed_session: string | null
          secret_hash: string
          session_id: string
          tries: number
          unsent: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code_hashes?: string[]
          created_at?: string
          finished_at?: string | null
          id?: string
          known_device: boolean
          mailed_at?: string[]
          needs: string
          sealed_session?: string | null
          secret_hash: string
          session_id: string
          tries?: number
          unsent?: number
          user_id: string
        }
        Update: {
          code_hashes?: string[]
          created_at?: string
          finished_at?: string | null
          id?: string
          known_device?: boolean
          mailed_at?: string[]
          needs?: string
          sealed_session?: string | null
          secret_hash?: string
          session_id?: string
          tries?: number
          unsent?: number
          user_id?: string
        }
        Relationships: []
      }
      species: {
        Row: {
          created_at: string
          data: NonNullable<Json>
          description: NonNullable<Json>
          id: string
          name: NonNullable<Json>
          ruleset: string
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data?: NonNullable<Json>
          description?: NonNullable<Json>
          id?: string
          name: NonNullable<Json>
          ruleset?: string
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          data?: NonNullable<Json>
          description?: NonNullable<Json>
          id?: string
          name?: NonNullable<Json>
          ruleset?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      spells: {
        Row: {
          created_at: string
          data: NonNullable<Json>
          description: NonNullable<Json>
          id: string
          level: number
          name: NonNullable<Json>
          ruleset: string
          school: string
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data?: NonNullable<Json>
          description?: NonNullable<Json>
          id?: string
          level: number
          name: NonNullable<Json>
          ruleset?: string
          school: string
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          data?: NonNullable<Json>
          description?: NonNullable<Json>
          id?: string
          level?: number
          name?: NonNullable<Json>
          ruleset?: string
          school?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      srd_overrides: {
        Row: {
          created_at: string
          data: Json | null
          description: Json | null
          id: string
          image: Json | null
          kind: string
          name: Json | null
          revision: number
          ruleset: string
          slug: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data?: Json | null
          description?: Json | null
          id?: string
          image?: Json | null
          kind: string
          name?: Json | null
          revision?: number
          ruleset?: string
          slug: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          data?: Json | null
          description?: Json | null
          id?: string
          image?: Json | null
          kind?: string
          name?: Json | null
          revision?: number
          ruleset?: string
          slug?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      storage_usage: {
        Row: {
          media_bytes: number
          row_count: number
          subject_id: string
          subject_type: string
          text_bytes: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          media_bytes?: number
          row_count?: number
          subject_id: string
          subject_type: string
          text_bytes?: number
          updated_at?: string
        }
        Update: {
          media_bytes?: number
          row_count?: number
          subject_id?: string
          subject_type?: string
          text_bytes?: number
          updated_at?: string
        }
        Relationships: []
      }
      subclasses: {
        Row: {
          class_id: string
          created_at: string
          data: NonNullable<Json>
          description: NonNullable<Json>
          id: string
          name: NonNullable<Json>
          ruleset: string
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          class_id: string
          created_at?: string
          data?: NonNullable<Json>
          description?: NonNullable<Json>
          id?: string
          name: NonNullable<Json>
          ruleset?: string
          slug: string
          updated_at?: string
        }
        Update: {
          class_id?: string
          created_at?: string
          data?: NonNullable<Json>
          description?: NonNullable<Json>
          id?: string
          name?: NonNullable<Json>
          ruleset?: string
          slug?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subclasses_class_id_fkey"
            columns: ["class_id"]
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
        ]
      }
      system_settings: {
        Row: {
          auth_enabled: boolean
          id: number
          maintenance_message: string | null
          maintenance_mode: boolean
          mfa_enforced_globally: boolean
          password_auth_allowed: boolean
          registration_open: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          auth_enabled?: boolean
          id?: number
          maintenance_message?: string | null
          maintenance_mode?: boolean
          mfa_enforced_globally?: boolean
          password_auth_allowed?: boolean
          registration_open?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          auth_enabled?: boolean
          id?: number
          maintenance_message?: string | null
          maintenance_mode?: boolean
          mfa_enforced_globally?: boolean
          password_auth_allowed?: boolean
          registration_open?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      trusted_devices: {
        Row: {
          created_at: string
          expires_at: string
          factor: string
          id: string
          kind: string
          secret_hash: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string
          factor: string
          id?: string
          kind: string
          secret_hash: string
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          factor?: string
          id?: string
          kind?: string
          secret_hash?: string
          user_id?: string
        }
        Relationships: []
      }
      used_passwords: {
        Row: {
          created_at: string
          digest: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          digest: string
          id?: string
          user_id: string
        }
        Update: {
          created_at?: string
          digest?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      user_catalog_index: {
        Row: {
          ciphertext: string
          id: string
          iv: string
          revision: number
          updated_at: string
          user_id: string
          wrapped_key: string
        }
        ComputedFields: never
        Insert: {
          ciphertext: string
          id?: string
          iv: string
          revision?: number
          updated_at?: string
          user_id: string
          wrapped_key: string
        }
        Update: {
          ciphertext?: string
          id?: string
          iv?: string
          revision?: number
          updated_at?: string
          user_id?: string
          wrapped_key?: string
        }
        Relationships: []
      }
      user_key_vaults: {
        Row: {
          created_at: string | null
          encrypted_private_key: string
          encrypted_used_passwords: string | null
          id: string
          kdf_iterations: number | null
          kdf_salt: string
          updated_at: string | null
          user_id: string
          vault_type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          encrypted_private_key: string
          encrypted_used_passwords?: string | null
          id?: string
          kdf_iterations?: number | null
          kdf_salt: string
          updated_at?: string | null
          user_id: string
          vault_type: string
        }
        Update: {
          created_at?: string | null
          encrypted_private_key?: string
          encrypted_used_passwords?: string | null
          id?: string
          kdf_iterations?: number | null
          kdf_salt?: string
          updated_at?: string | null
          user_id?: string
          vault_type?: string
        }
        Relationships: []
      }
      user_recovery_codes: {
        Row: {
          code_hash: string
          created_at: string | null
          id: string
          is_used: boolean | null
          used_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code_hash: string
          created_at?: string | null
          id?: string
          is_used?: boolean | null
          used_at?: string | null
          user_id: string
        }
        Update: {
          code_hash?: string
          created_at?: string | null
          id?: string
          is_used?: boolean | null
          used_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      wiki_editors: {
        Row: {
          campaign_id: string
          character_id: string | null
          content_id: string
          created_at: string
          id: string
          party_id: string | null
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          character_id?: string | null
          content_id: string
          created_at?: string
          id?: string
          party_id?: string | null
        }
        Update: {
          campaign_id?: string
          character_id?: string | null
          content_id?: string
          created_at?: string
          id?: string
          party_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "wiki_editors_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wiki_editors_character_id_fkey"
            columns: ["character_id"]
            referencedRelation: "characters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wiki_editors_content_id_fkey"
            columns: ["content_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wiki_editors_party_id_fkey"
            columns: ["party_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id"]
          },
        ]
      }
      wiki_reads: {
        Row: {
          campaign_id: string
          content_id: string
          read_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          content_id: string
          read_at?: string
          user_id: string
        }
        Update: {
          campaign_id?: string
          content_id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wiki_reads_campaign_id_fkey"
            columns: ["campaign_id"]
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wiki_reads_content_id_fkey"
            columns: ["content_id"]
            referencedRelation: "campaign_content"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_quest: {
        Args: {
          p_character_id?: string
          p_party_id?: string
          p_quest_id: string
        }
        Returns: undefined
      }
      add_sign_in_code: {
        Args: { p_code_hash: string; p_secret_hash: string }
        Returns: string
      }
      admin_list_users: {
        Args: { p_limit?: number; p_query?: string }
        Returns: {
          avatar_url: string
          created_at: string
          display_name: string
          email: string
          id: string
          is_admin: boolean
          is_banned: boolean
          mfa_enabled: boolean
          updated_at: string
          username: string
        }[]
      }
      append_encounter_event: {
        Args: {
          p_ciphertext: string
          p_encounter_id: string
          p_iv: string
          p_key_version: number
          p_scope: string
        }
        Returns: {
          created_at: string
          id: string
          seq: number
        }[]
      }
      appoint_party_deputy: {
        Args: { p_character_id?: string; p_party_id: string }
        Returns: undefined
      }
      appoint_party_leader: {
        Args: { p_character_id?: string; p_party_id: string }
        Returns: undefined
      }
      approve_character: {
        Args: {
          p_character_id: string
          p_revision: number
          p_sheet_hash: string
          p_signature: string
          p_snapshot: string
          p_snapshot_iv: string
        }
        Returns: string
      }
      assign_character: {
        Args: { p_campaign_id: string; p_character_id: string; p_grants: Json }
        Returns: undefined
      }
      assign_media_to_campaign: {
        Args: {
          p_bucket_id: string
          p_campaign_id: string
          p_object_path: string
          p_user_id: string
        }
        Returns: boolean
      }
      backfill_campaign_session: {
        Args: {
          p_campaign_id: string
          p_ended_at: string
          p_started_at: string
        }
        Returns: string
      }
      begin_closing_account: {
        Args: { p_since?: string; p_user_id: string }
        Returns: string
      }
      break_campaign_document_seal: {
        Args: { p_campaign_id: string; p_text_id: string }
        Returns: {
          broken_at: string
          broken_by: string
          sealed_at: string
        }[]
      }
      campaign_crowns: { Args: { p_campaign_id: string }; Returns: Json }
      campaign_dm_key_gone: {
        Args: { p_campaign_id: string }
        Returns: boolean
      }
      campaign_key_recipients: {
        Args: { p_campaign_id: string }
        Returns: {
          key_kind: string
          key_version: number
          public_key_mlkem: string
          public_key_x25519: string
          user_id: string
        }[]
      }
      campaign_keys_held_by_others: {
        Args: { p_campaign_id: string }
        Returns: string[]
      }
      campaign_keys_only_with: {
        Args: { p_campaign_id: string; p_user_id: string }
        Returns: string[]
      }
      campaign_storage_breakdown: {
        Args: { p_campaign_id: string }
        Returns: {
          module: string
          row_count: number
          text_bytes: number
        }[]
      }
      campaign_takeover: {
        Args: { p_campaign_id: string }
        Returns: {
          ends_at: string
          may_from: string
        }[]
      }
      campaign_trade_papers: {
        Args: { p_campaign_id: string; p_character_id: string }
        Returns: {
          distribution_id: string
          dm_key_version: number
          document_id: string
          gone: boolean
          id: string
          label: string
          label_author: string
          label_iv: string
          label_signature: string
          side: string
          trade_id: string
          wrapped_key: string
        }[]
      }
      can_delete_media: {
        Args: { p_bucket_id: string; p_object_path: string; p_user_id: string }
        Returns: boolean
      }
      can_read_media: {
        Args: { p_bucket_id: string; p_object_path: string; p_user_id: string }
        Returns: boolean
      }
      cancel_campaign_rest: { Args: { p_rest_id: string }; Returns: undefined }
      cancel_character_trade: {
        Args: { p_trade_id: string }
        Returns: undefined
      }
      cast_party_vote: {
        Args: {
          p_choice_character_id?: string
          p_party_id: string
          p_voter_character_id: string
          p_withdraw?: boolean
        }
        Returns: undefined
      }
      character_state_kept: {
        Args: { p_character_id: string }
        Returns: boolean
      }
      check_inventory_transfer: {
        Args: {
          p_confirmed: boolean
          p_distribution_id: string
          p_papers?: Json
        }
        Returns: boolean
      }
      check_registration_invite: { Args: { p_code: string }; Returns: boolean }
      claim_password_seed_challenge: {
        Args: { p_id: string; p_max_attempts: number }
        Returns: {
          secret_hash: string
          user_id: string
        }[]
      }
      closing_overview: {
        Args: Record<PropertyKey, never>
        Returns: {
          begun_at: string
          closing_since: string
          deleted_at: string
          unchecked: number
          unconfirmed: number
          user_id: string
        }[]
      }
      confirm_character_trade: {
        Args: {
          p_confirmed: boolean
          p_distribution_id: string
          p_trade_id: string
        }
        Returns: string
      }
      confirm_encounter_booking: {
        Args: { p_character_id: string; p_encounter_id: string; p_seq: number }
        Returns: undefined
      }
      confirm_media: {
        Args: { p_bucket_id: string; p_object_path: string }
        Returns: undefined
      }
      confirm_npc_story: {
        Args: { p_character_id: string; p_revision: number }
        Returns: undefined
      }
      convert_character_to_npc: {
        Args: {
          p_absent?: Json
          p_character_id: string
          p_grants: Json
          p_key_version: number
          p_sections: Json
        }
        Returns: string
      }
      copy_encounter_events: {
        Args: {
          p_copies: Json
          p_encounter_id: string
          p_key_version: number
          p_scope: string
        }
        Returns: number
      }
      create_character_checkpoint: {
        Args: { p_character_id: string; p_reason: string }
        Returns: string
      }
      create_character_section: {
        Args: {
          p_campaign_key_version?: number
          p_character_id: string
          p_ciphertext: string
          p_iv: string
          p_key_version: number
          p_section: string
          p_signature: string
          p_wrapped_key: string
        }
        Returns: undefined
      }
      create_npc: {
        Args: { p_campaign_id: string }
        Returns: {
          id: string
          key_version: number
          public_id: string
        }[]
      }
      create_reserve_character: {
        Args: { p_campaign_id: string }
        Returns: {
          id: string
          key_version: number
          public_id: string
        }[]
      }
      decide_character_trade: {
        Args: { p_decision: string; p_distribution_id: string }
        Returns: undefined
      }
      decide_condition_request: {
        Args: { p_decision: string; p_distribution_id: string }
        Returns: undefined
      }
      decide_item_request: {
        Args: {
          p_answer?: Json
          p_campaign_id: string
          p_decision: string
          p_distribution_id: string
        }
        Returns: string
      }
      decide_party_request: {
        Args: { p_decision: string; p_distribution_id: string; p_seen?: number }
        Returns: undefined
      }
      decide_shop_trade: {
        Args: { p_decision: string; p_distribution_id: string }
        Returns: undefined
      }
      delete_encounter: {
        Args: { p_encounter_id: string; p_force?: boolean }
        Returns: undefined
      }
      delete_npc: { Args: { p_character_id: string }; Returns: undefined }
      distribute_encounter_loot: {
        Args: {
          p_campaign_id: string
          p_distribution_id: string
          p_encounter_id: string
          p_entries?: Json
          p_known?: string
        }
        Returns: boolean
      }
      drop_own_passages: {
        Args: { p_campaign_id: string; p_passage_ids: string[] }
        Returns: number
      }
      end_account_session: {
        Args: { p_session_id: string; p_user_id: string }
        Returns: boolean
      }
      end_crown_request: { Args: { p_campaign_id: string }; Returns: string }
      end_encounter: { Args: { p_encounter_id: string }; Returns: undefined }
      enrich_campaign_log: {
        Args: {
          p_details: string
          p_iv: string
          p_key_version: number
          p_log_id: string
          p_severity: string
        }
        Returns: undefined
      }
      find_user_by_identifier: {
        Args: { p_identifier: string }
        Returns: {
          email: string
          id: string
        }[]
      }
      finish_character_handover: {
        Args: { p_character_id: string; p_grants: Json; p_sections: Json }
        Returns: number
      }
      finish_media_removal: {
        Args: { p_bucket_id: string; p_object_paths: string[] }
        Returns: undefined
      }
      finish_play_requests: {
        Args: { p_applied: boolean; p_character_id: string; p_ids: string[] }
        Returns: undefined
      }
      flag_inventory_dm_wraps: {
        Args: { p_campaign_id: string; p_entry_ids: string[] }
        Returns: number
      }
      forget_second_factors: { Args: { p_user_id: string }; Returns: undefined }
      former_rows_to_check: {
        Args: { p_limit: number }
        Returns: unknown[]
        SetofOptions: {
          from: "*"
          to: "former_rows"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      former_rows_to_confirm: {
        Args: {
          p_campaign_id: string
          p_ids?: string[]
          p_limit: number
          p_vouch?: boolean
        }
        Returns: unknown[]
        SetofOptions: {
          from: "*"
          to: "former_rows"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_campaign_invite: {
        Args: { p_code: string }
        Returns: {
          already_member: boolean
          campaign_fallback_banner: string
          campaign_public_id: string
          campaign_thumbnail_crops: Json
          campaign_thumbnail_url: string
          campaign_title: string
          expires_at: string
          role: string
        }[]
      }
      hand_over_character: {
        Args: {
          p_character_id: string
          p_grants: Json
          p_inventory: Json
          p_to: string
        }
        Returns: undefined
      }
      hand_over_encounter_result: {
        Args: {
          p_character_id: string
          p_ciphertext: string
          p_encounter_id: string
          p_iv: string
          p_key_version: number
          p_request_id: string
        }
        Returns: undefined
      }
      hook_before_user_created: { Args: { event: Json }; Returns: Json }
      inventory_dm_stale: {
        Args: { p_campaign_id: string }
        Returns: {
          character_id: string
          entry_id: string
          party_id: string
          reader_key_version: number
          wrapped_key: string
        }[]
      }
      keep_account: { Args: { p_user_id: string }; Returns: boolean }
      keep_map_copy: { Args: { p_drawing_id: string }; Returns: string }
      leave_campaign: { Args: { p_campaign_id: string }; Returns: undefined }
      left_private_journals: {
        Args: Record<PropertyKey, never>
        Returns: {
          campaign_id: string
          entries: number
          left_at: string
          title: string
        }[]
      }
      lift_map_fog: {
        Args: {
          p_campaign_id: string
          p_ciphertext: string
          p_drop_moves?: boolean
          p_grants?: Json
          p_iv: string
          p_key_version: number
          p_map_id: string
          p_revision: number
          p_signature: string
          p_visibility: string
        }
        Returns: number
      }
      link_map_drawing: {
        Args: { p_drawing_id: string; p_map_id: string }
        Returns: undefined
      }
      list_account_sessions: {
        Args: { p_user_id: string }
        Returns: {
          browser: string
          country: string
          session_id: string
          signed_in_at: string
          system: string
          used_at: string
        }[]
      }
      log_quest_status: {
        Args: { p_campaign_id: string; p_content_id: string; p_status: string }
        Returns: undefined
      }
      log_shop_event: {
        Args: {
          p_campaign_id: string
          p_character_id: string
          p_event: string
          p_shop_id: string
        }
        Returns: undefined
      }
      mark_campaign_logs_read: {
        Args: { p_all?: boolean; p_campaign_id: string; p_log_ids: string[] }
        Returns: undefined
      }
      mark_campaign_visit: {
        Args: { p_campaign_id: string }
        Returns: {
          read_log_ids: string[]
          since: string
        }[]
      }
      mark_wiki_read: {
        Args: { p_campaign_id: string; p_content_id: string }
        Returns: string
      }
      media_to_remove: {
        Args: { p_limit: number }
        Returns: {
          bucket_id: string
          object_path: string
        }[]
      }
      move_map_figure: {
        Args: {
          p_character_id: string
          p_ciphertext: string
          p_iv: string
          p_key_number: number
          p_sheet_id: string
        }
        Returns: string
      }
      note_account_device: {
        Args: { p_device_hash: string; p_user_id: string }
        Returns: string
      }
      note_sign_in_use: {
        Args: {
          p_device_hash?: string
          p_session_id: string
          p_user_id: string
        }
        Returns: undefined
      }
      note_used_password: {
        Args: { p_digest: string; p_first?: boolean; p_user_id: string }
        Returns: undefined
      }
      notify_advancement: {
        Args: {
          p_campaign_id: string
          p_character_ids: string[]
          p_kind: string
        }
        Returns: undefined
      }
      notify_character_leveled: {
        Args: { p_character_id: string }
        Returns: undefined
      }
      npc_conversion_blockers: {
        Args: { p_character_id: string }
        Returns: {
          reason: string
          ref_id: string
        }[]
      }
      npc_inventory_missing: {
        Args: { p_character_id: string }
        Returns: {
          entry_id: string
          user_id: string
        }[]
      }
      npc_inventory_to_take: {
        Args: { p_campaign_id: string }
        Returns: {
          character_id: string
          dm_key_version: number
          entry_id: string
        }[]
      }
      old_encounter_events: {
        Args: {
          p_after_encounter?: string
          p_after_seq?: number
          p_campaign_id: string
          p_limit?: number
        }
        Returns: {
          ciphertext: string
          current_version: number
          encounter_id: string
          iv: string
          key_version: number
          scope: string
          seq: number
        }[]
      }
      open_campaign_rest: {
        Args: {
          p_campaign_id: string
          p_ciphertext: string
          p_iv: string
          p_key_version: number
          p_rest_id: string
        }
        Returns: undefined
      }
      open_character_trade: {
        Args: {
          p_campaign_id: string
          p_entries: Json
          p_from: string
          p_papers?: Json
          p_to: string
        }
        Returns: string
      }
      open_sign_in_attempt: {
        Args: {
          p_code_hash?: string
          p_known: boolean
          p_sealed_session?: string
          p_secret_hash: string
          p_session_id: string
          p_user_id: string
        }
        Returns: string
      }
      party_inventory_missing: {
        Args: { p_party_id: string }
        Returns: {
          entry_id: string
          user_id: string
        }[]
      }
      party_storage_counts: {
        Args: { p_campaign_id: string; p_party_ids: string[] }
        Returns: {
          changes: number
          party_id: string
        }[]
      }
      pass_campaign_document: {
        Args: {
          p_campaign_id: string
          p_document_id: string
          p_document_key_version: number
          p_grants: Json
          p_place_ciphertext: string
          p_place_id: string
          p_place_iv: string
          p_place_signature: string
          p_receivers: string[]
          p_text_id: string
          p_text_key_version: number
        }
        Returns: undefined
      }
      pause_encounter: { Args: { p_encounter_id: string }; Returns: undefined }
      pause_mail_codes: {
        Args: { p_admin_id: string; p_ip_address?: string; p_on: boolean }
        Returns: string
      }
      pending_email_change: {
        Args: { p_token_hash: string }
        Returns: {
          old_email: string
          user_id: string
        }[]
      }
      place_rest_character: {
        Args: {
          p_character_id: string
          p_ciphertext?: string
          p_iv?: string
          p_key_version?: number
          p_rest_id: string
          p_state: string
          p_terms: number
        }
        Returns: undefined
      }
      play_request_outcomes: {
        Args: { p_character_id: string; p_ids: string[] }
        Returns: {
          outcome: string
          request_id: string
        }[]
      }
      protected_content: {
        Args: { p_campaign_id: string; p_ids: string[] }
        Returns: string[]
      }
      put_media_aside: {
        Args: {
          p_bucket_id: string
          p_object_paths: string[]
          p_unused: boolean
          p_user_id: string
        }
        Returns: number
      }
      record_character_trade: {
        Args: {
          p_campaign_id: string
          p_entries: Json
          p_from: string
          p_to: string
        }
        Returns: string
      }
      record_inventory_changes: {
        Args: {
          p_campaign_id: string
          p_distribution_id?: string
          p_entries: Json
          p_seen?: Json
        }
        Returns: string[]
      }
      record_own_condition_change: {
        Args: { p_campaign_id: string; p_entry: Json; p_mode: string }
        Returns: string
      }
      record_own_inventory_exchange: {
        Args: { p_campaign_id: string; p_entry: Json }
        Returns: string
      }
      record_own_inventory_gift: {
        Args: { p_campaign_id: string; p_entry: Json }
        Returns: string
      }
      record_own_inventory_recovery: {
        Args: { p_campaign_id: string; p_entry: Json }
        Returns: string
      }
      record_own_inventory_text: {
        Args: { p_campaign_id: string; p_entry: Json }
        Returns: string
      }
      record_own_inventory_use: {
        Args: { p_campaign_id: string; p_entry: Json }
        Returns: string
      }
      record_party_transfer: {
        Args: {
          p_campaign_id: string
          p_entries: Json
          p_kind: string
          p_party_id: string
          p_seen?: number
        }
        Returns: string
      }
      redeem_campaign_invite: { Args: { p_code: string }; Returns: string }
      register_encounter_characters: {
        Args: { p_character_ids: string[]; p_encounter_id: string }
        Returns: undefined
      }
      registration_invite_target: { Args: { p_code: string }; Returns: string }
      rekey_character: {
        Args: { p_character_id: string; p_owner_grants: Json; p_sections: Json }
        Returns: number
      }
      release_character: {
        Args: { p_character_id: string }
        Returns: undefined
      }
      release_media: {
        Args: { p_bucket_id: string; p_object_path: string }
        Returns: undefined
      }
      replace_lost_dm_key: {
        Args: {
          p_campaign_id: string
          p_dm_public_key_mlkem: string
          p_dm_public_key_x25519: string
          p_from_version: number
          p_key_check: string
          p_wrapped_key: string
        }
        Returns: number
      }
      replace_npc_grants: {
        Args: { p_character_id: string; p_grants: Json }
        Returns: undefined
      }
      replace_recovery_codes: {
        Args: { p_hashes: string[]; p_user_id: string }
        Returns: undefined
      }
      request_account_deletion: {
        Args: { p_heirs: Json; p_kept_at?: string; p_user_id: string }
        Returns: string
      }
      request_campaign_crown: {
        Args: { p_campaign_id: string }
        Returns: {
          absent_days: number
          due_at: string
          owner_id: string
          request_id: string
        }[]
      }
      request_item: {
        Args: { p_campaign_id: string; p_entry: Json }
        Returns: string
      }
      request_shop_trade: {
        Args: { p_campaign_id: string; p_entry: Json; p_shop_id: string }
        Returns: string
      }
      reseal_npc_section: {
        Args: {
          p_character_id: string
          p_ciphertext: string
          p_grants: Json
          p_iv: string
          p_key_version: number
          p_revision: number
          p_section: string
          p_signature: string
        }
        Returns: undefined
      }
      reserve_media: {
        Args: {
          p_bucket_id: string
          p_byte_size: number
          p_campaign_id?: string
          p_content_id?: string
          p_object_path: string
          p_user_id: string
        }
        Returns: string
      }
      reshare_character: {
        Args: { p_character_id: string; p_grants: Json; p_sections: Json }
        Returns: number
      }
      restart_campaign_key: {
        Args: {
          p_campaign_id: string
          p_dm_public_key_mlkem?: string
          p_dm_public_key_x25519?: string
          p_from_version: number
          p_key_check: string
          p_key_kind: string
          p_wrapped_key: string
        }
        Returns: number
      }
      resume_encounter: { Args: { p_encounter_id: string }; Returns: undefined }
      revise_campaign_rest: {
        Args: {
          p_ciphertext: string
          p_iv: string
          p_key_version: number
          p_new_terms: boolean
          p_rest_id: string
          p_revision: number
        }
        Returns: undefined
      }
      revise_character_trade: {
        Args: {
          p_distribution_id: string
          p_entries: Json
          p_papers?: Json
          p_trade_id: string
        }
        Returns: string
      }
      rewrap_inventory_for_dm: {
        Args: { p_campaign_id: string; p_dm_key_version: number; p_rows: Json }
        Returns: number
      }
      rotate_campaign_key: {
        Args: {
          p_campaign_id: string
          p_dm_public_key_mlkem?: string
          p_dm_public_key_x25519?: string
          p_from_version: number
          p_key_check: string
          p_key_kind: string
          p_rewrapped?: Json
          p_rewrapped_content?: Json
          p_wrapped_key: string
        }
        Returns: number
      }
      save_campaign_content: {
        Args: {
          p_campaign_id: string
          p_ciphertext: string
          p_content_id: string
          p_grants?: Json
          p_iv: string
          p_key_version: number
          p_kind: string
          p_revision: number
          p_signature: string
          p_visibility: string
        }
        Returns: number
      }
      save_campaign_document: {
        Args: {
          p_campaign_id: string
          p_ciphertext: string
          p_content_id: string
          p_grants?: Json
          p_holders: string[]
          p_iv: string
          p_key_version: number
          p_kind: string
          p_revision: number
          p_signature: string
          p_text_id?: string
          p_visibility: string
        }
        Returns: number
      }
      save_former_origins: {
        Args: { p_confirmed_by?: string; p_rows: Json }
        Returns: number
      }
      save_map_board: {
        Args: {
          p_board: Json
          p_copies: Json
          p_drop_moves?: boolean
          p_fog?: Json
          p_map_id: string
          p_taken?: Json
        }
        Returns: undefined
      }
      save_map_fog: {
        Args: { p_groups: Json; p_map_id: string }
        Returns: undefined
      }
      save_map_pieces: {
        Args: { p_drawing_id: string; p_pieces: Json }
        Returns: undefined
      }
      save_shop_paper: {
        Args: {
          p_campaign_id: string
          p_document: Json
          p_rows: Json
          p_shop: Json
          p_text: Json
        }
        Returns: undefined
      }
      save_shop_rows: {
        Args: {
          p_campaign_id: string
          p_decision?: string
          p_distribution_id?: string
          p_entry?: Json
          p_papers?: Json
          p_rows: Json
        }
        Returns: undefined
      }
      seal_campaign_document: {
        Args: { p_campaign_id: string; p_text_id: string }
        Returns: string
      }
      set_aside_campaign_key: {
        Args: { p_campaign_id: string; p_key_kind: string }
        Returns: boolean
      }
      set_campaign_assistant: {
        Args: { p_campaign_id: string; p_enabled: boolean }
        Returns: boolean
      }
      set_campaign_deputy: {
        Args: { p_campaign_id: string; p_user_id: string }
        Returns: undefined
      }
      set_character_inactive: {
        Args: { p_character_id: string; p_inactive: boolean }
        Returns: undefined
      }
      set_character_reserve: {
        Args: { p_campaign_id?: string; p_character_id: string }
        Returns: undefined
      }
      set_log_notify_level: {
        Args: { p_campaign_id: string; p_level: string }
        Returns: undefined
      }
      set_npc_combat: {
        Args: { p_character_id: string; p_combat: string }
        Returns: undefined
      }
      set_npc_controller: {
        Args: { p_can_play: boolean; p_character_id: string; p_user_id: string }
        Returns: undefined
      }
      set_npc_revealed: {
        Args: { p_character_id: string; p_revealed: boolean }
        Returns: undefined
      }
      set_party_inactive: {
        Args: { p_inactive: boolean; p_party_id: string }
        Returns: undefined
      }
      settle_character_edit: {
        Args: {
          p_character_id: string
          p_edit_id: string
          p_revision: number
          p_sections: Json
          p_snapshot?: string
          p_snapshot_iv?: string
          p_unkept?: boolean
        }
        Returns: undefined
      }
      share_npc_inventory: {
        Args: { p_character_id: string; p_rows: Json }
        Returns: number
      }
      share_party_inventory: {
        Args: { p_campaign_id: string; p_party_id: string; p_rows: Json }
        Returns: number
      }
      skip_encounter_loot: {
        Args: { p_campaign_id: string; p_encounter_id: string }
        Returns: boolean
      }
      start_campaign_rest: {
        Args: { p_rest_id: string; p_revision: number }
        Returns: string
      }
      start_crown_request: {
        Args: { p_mailed: boolean; p_request_id: string }
        Returns: boolean
      }
      start_encounter: {
        Args: { p_campaign_id: string; p_character_ids?: string[] }
        Returns: string
      }
      store_key_vaults: {
        Args: {
          p_confirmed?: boolean
          p_keys: Json
          p_used_passwords?: string
          p_user_id: string
          p_vaults: Json
        }
        Returns: {
          added_signing_keys: boolean
          replaced: string[]
        }[]
      }
      take_back_sign_in_code: {
        Args: { p_code_hash: string; p_secret_hash: string }
        Returns: undefined
      }
      take_back_view_files: {
        Args: { p_campaign_id: string; p_paths: string[] }
        Returns: undefined
      }
      take_campaign_rests: {
        Args: { p_character_id: string; p_rest_ids: string[] }
        Returns: undefined
      }
      take_over_campaign: { Args: { p_campaign_id: string }; Returns: string }
      take_sign_in_try: {
        Args: { p_code_hash: string; p_secret_hash: string }
        Returns: {
          sealed_session: string
          session_id: string
          state: string
          tries_left: number
          user_id: string
        }[]
      }
      tidy_map_files: {
        Args: {
          p_keep: string[]
          p_map_id: string
          p_replaced: string[]
          p_revision: number
        }
        Returns: number
      }
      transfer_campaign_ownership: {
        Args: {
          p_become_deputy?: boolean
          p_campaign_id: string
          p_new_owner_id: string
          p_previous_role: string
        }
        Returns: undefined
      }
      unbooked_encounters: {
        Args: { p_campaign_id: string }
        Returns: {
          character_id: string
          encounter_id: string
          ended_at: string
          last_seq: number
          started_at: string
        }[]
      }
      unconfirmed_encounters: {
        Args: { p_campaign_id: string }
        Returns: string[]
      }
      undo_own_inventory_entry: {
        Args: { p_campaign_id: string; p_entry_id: string }
        Returns: undefined
      }
      withdraw_quest_acceptance: {
        Args: { p_quest_id: string }
        Returns: undefined
      }
      withhold_content: {
        Args: {
          p_campaign_id: string
          p_content_id: string
          p_user_ids?: string[]
        }
        Returns: undefined
      }
    }
    Enums: {
      [_ in never]: never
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
