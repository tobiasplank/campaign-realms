export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type CampaignRole = 'owner' | 'co_owner' | 'dm' | 'player' | 'guest';

export type VaultType = 'password_argon2id' | 'passkey_prf' | 'recovery_seed' | 'blinded_escrow';
export type DeviceHandshakeStatus = 'pending' | 'approved' | 'rejected' | 'expired';
export type CampaignMessageType = 'chat' | 'roll' | 'handout';

export interface UserKeyVault {
  id: string;
  user_id: string;
  vault_type: VaultType;
  encrypted_private_key: string;
  kdf_salt: string;
  kdf_iterations: number;
  created_at: string;
  updated_at: string;
}

export interface CampaignKey {
  id: string;
  campaign_id: string;
  user_id: string;
  encrypted_campaign_key: string;
  key_version: number;
  created_at: string;
}

export interface CampaignSocialRecoverySettings {
  id: string;
  campaign_id: string;
  user_id: string;
  is_enabled: boolean;
  threshold_k: number;
  total_shards_n: number;
  updated_at: string;
}

export interface CampaignSocialRecoveryShard {
  id: string;
  campaign_id: string;
  owner_user_id: string;
  trustee_user_id: string;
  encrypted_shard: string;
  created_at: string;
}

export interface DeviceHandshakeRequest {
  id: string;
  user_id: string;
  ephemeral_public_key: string;
  encrypted_payload: string | null;
  status: DeviceHandshakeStatus;
  expires_at: string;
  created_at: string;
}

export interface CampaignMessage {
  id: string;
  campaign_id: string;
  sender_id: string;
  encrypted_content: string;
  iv: string;
  message_type: CampaignMessageType;
  created_at: string;
}

export interface CampaignSecret {
  id: string;
  campaign_id: string;
  creator_id: string;
  title: string;
  encrypted_content: string;
  iv: string;
  created_at: string;
  updated_at: string;
}

export interface CampaignModules {
  battlemaps: boolean;
  audio: boolean;
  codex: boolean;
  handouts: boolean;
}

export interface CampaignMember {
  id: string;
  campaign_id: string;
  user_id: string;
  role: CampaignRole;
  joined_at: string;
}

export interface Campaign {
  id: string;
  owner_id: string;
  title: string;
  description?: string | null;
  languages: string[];
  thumbnail_url?: string | null;
  max_seats: number;
  storage_bytes_used: number;
  modules: CampaignModules;
  is_suspended: boolean;
  suspension_reason?: string | null;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface SystemSettings {
  id: number;
  auth_enabled: boolean;
  password_auth_allowed: boolean;
  mfa_enforced_globally: boolean;
  registration_open: boolean;
  maintenance_mode: boolean;
  maintenance_message?: string | null;
  updated_at: string;
  updated_by?: string | null;
}

export interface AdminAuditLog {
  id: string;
  admin_id: string;
  action: string;
  target_type: 'user' | 'campaign' | 'system';
  target_id?: string | null;
  metadata: Record<string, any>;
  ip_address?: string | null;
  created_at: string;
}

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          username: string;
          email: string;
          display_name: string | null;
          avatar_url: string | null;
          mfa_enabled?: boolean;
          is_admin?: boolean;
          is_banned?: boolean;
          last_password_change?: string;
          public_key_x25519?: string | null;
          public_key_mlkem?: string | null;
          key_version?: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          username: string;
          email: string;
          display_name?: string | null;
          avatar_url?: string | null;
          mfa_enabled?: boolean;
          is_admin?: boolean;
          is_banned?: boolean;
          last_password_change?: string;
          public_key_x25519?: string | null;
          public_key_mlkem?: string | null;
          key_version?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          username?: string;
          email?: string;
          display_name?: string | null;
          avatar_url?: string | null;
          mfa_enabled?: boolean;
          is_admin?: boolean;
          is_banned?: boolean;
          last_password_change?: string;
          public_key_x25519?: string | null;
          public_key_mlkem?: string | null;
          key_version?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "profiles_id_fkey";
            columns: ["id"];
            isOneToOne: true;
            referencedRelation: "users";
            referencedColumns: ["id"];
          }
        ];
      };
      user_recovery_codes: {
        Row: {
          id: string;
          user_id: string;
          code_hash: string;
          is_used: boolean;
          used_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          code_hash: string;
          is_used?: boolean;
          used_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          code_hash?: string;
          is_used?: boolean;
          used_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_recovery_codes_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          }
        ];
      };
      system_settings: {
        Row: {
          id: number;
          auth_enabled: boolean;
          password_auth_allowed: boolean;
          mfa_enforced_globally: boolean;
          registration_open: boolean;
          maintenance_mode: boolean;
          maintenance_message: string | null;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          id?: number;
          auth_enabled?: boolean;
          password_auth_allowed?: boolean;
          mfa_enforced_globally?: boolean;
          registration_open?: boolean;
          maintenance_mode?: boolean;
          maintenance_message?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          id?: number;
          auth_enabled?: boolean;
          password_auth_allowed?: boolean;
          mfa_enforced_globally?: boolean;
          registration_open?: boolean;
          maintenance_mode?: boolean;
          maintenance_message?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "system_settings_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          }
        ];
      };
      admin_audit_logs: {
        Row: {
          id: string;
          admin_id: string;
          action: string;
          target_type: 'user' | 'campaign' | 'system';
          target_id: string | null;
          metadata: Json;
          ip_address: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          admin_id: string;
          action: string;
          target_type: 'user' | 'campaign' | 'system';
          target_id?: string | null;
          metadata?: Json;
          ip_address?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          admin_id?: string;
          action?: string;
          target_type?: 'user' | 'campaign' | 'system';
          target_id?: string | null;
          metadata?: Json;
          ip_address?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "admin_audit_logs_admin_id_fkey";
            columns: ["admin_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          }
        ];
      };
      campaigns: {
        Row: {
          id: string;
          owner_id: string;
          title: string;
          description: string | null;
          languages: string[];
          thumbnail_url: string | null;
          max_seats: number;
          storage_bytes_used: number;
          modules: CampaignModules;
          is_suspended: boolean;
          suspension_reason: string | null;
          is_archived: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          owner_id: string;
          title: string;
          description?: string | null;
          languages?: string[];
          thumbnail_url?: string | null;
          max_seats?: number;
          storage_bytes_used?: number;
          modules?: CampaignModules;
          is_suspended?: boolean;
          suspension_reason?: string | null;
          is_archived?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          owner_id?: string;
          title?: string;
          description?: string | null;
          languages?: string[];
          thumbnail_url?: string | null;
          max_seats?: number;
          storage_bytes_used?: number;
          modules?: CampaignModules;
          is_suspended?: boolean;
          suspension_reason?: string | null;
          is_archived?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "campaigns_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          }
        ];
      };
      campaign_members: {
        Row: {
          id: string;
          campaign_id: string;
          user_id: string;
          role: CampaignRole;
          joined_at: string;
        };
        Insert: {
          id?: string;
          campaign_id: string;
          user_id: string;
          role: CampaignRole;
          joined_at?: string;
        };
        Update: {
          id?: string;
          campaign_id?: string;
          user_id?: string;
          role?: CampaignRole;
          joined_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "campaign_members_campaign_id_fkey";
            columns: ["campaign_id"];
            isOneToOne: false;
            referencedRelation: "campaigns";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "campaign_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          }
        ];
      };
      user_key_vaults: {
        Row: UserKeyVault;
        Insert: Omit<UserKeyVault, 'id' | 'created_at' | 'updated_at'> & {
          id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Omit<UserKeyVault, 'id'>>;
        Relationships: [
          {
            foreignKeyName: "user_key_vaults_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          }
        ];
      };
      campaign_keys: {
        Row: CampaignKey;
        Insert: Omit<CampaignKey, 'id' | 'created_at'> & {
          id?: string;
          created_at?: string;
        };
        Update: Partial<Omit<CampaignKey, 'id'>>;
        Relationships: [
          {
            foreignKeyName: "campaign_keys_campaign_id_fkey";
            columns: ["campaign_id"];
            isOneToOne: false;
            referencedRelation: "campaigns";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "campaign_keys_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          }
        ];
      };
      campaign_social_recovery_settings: {
        Row: CampaignSocialRecoverySettings;
        Insert: Omit<CampaignSocialRecoverySettings, 'id' | 'updated_at'> & {
          id?: string;
          updated_at?: string;
        };
        Update: Partial<Omit<CampaignSocialRecoverySettings, 'id'>>;
        Relationships: [
          {
            foreignKeyName: "campaign_social_recovery_settings_campaign_id_fkey";
            columns: ["campaign_id"];
            isOneToOne: false;
            referencedRelation: "campaigns";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "campaign_social_recovery_settings_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          }
        ];
      };
      campaign_social_recovery_shards: {
        Row: CampaignSocialRecoveryShard;
        Insert: Omit<CampaignSocialRecoveryShard, 'id' | 'created_at'> & {
          id?: string;
          created_at?: string;
        };
        Update: Partial<Omit<CampaignSocialRecoveryShard, 'id'>>;
        Relationships: [
          {
            foreignKeyName: "campaign_social_recovery_shards_campaign_id_fkey";
            columns: ["campaign_id"];
            isOneToOne: false;
            referencedRelation: "campaigns";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "campaign_social_recovery_shards_owner_user_id_fkey";
            columns: ["owner_user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "campaign_social_recovery_shards_trustee_user_id_fkey";
            columns: ["trustee_user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          }
        ];
      };
      device_handshake_requests: {
        Row: DeviceHandshakeRequest;
        Insert: Omit<DeviceHandshakeRequest, 'id' | 'created_at'> & {
          id?: string;
          created_at?: string;
        };
        Update: Partial<Omit<DeviceHandshakeRequest, 'id'>>;
        Relationships: [
          {
            foreignKeyName: "device_handshake_requests_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          }
        ];
      };
      campaign_messages: {
        Row: CampaignMessage;
        Insert: Omit<CampaignMessage, 'id' | 'created_at'> & {
          id?: string;
          created_at?: string;
        };
        Update: Partial<Omit<CampaignMessage, 'id'>>;
        Relationships: [
          {
            foreignKeyName: "campaign_messages_campaign_id_fkey";
            columns: ["campaign_id"];
            isOneToOne: false;
            referencedRelation: "campaigns";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "campaign_messages_sender_id_fkey";
            columns: ["sender_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          }
        ];
      };
      campaign_secrets: {
        Row: CampaignSecret;
        Insert: Omit<CampaignSecret, 'id' | 'created_at' | 'updated_at'> & {
          id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Omit<CampaignSecret, 'id'>>;
        Relationships: [
          {
            foreignKeyName: "campaign_secrets_campaign_id_fkey";
            columns: ["campaign_id"];
            isOneToOne: false;
            referencedRelation: "campaigns";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "campaign_secrets_creator_id_fkey";
            columns: ["creator_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          }
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      [_ in never]: never;
    };
    Enums: {
      campaign_role: CampaignRole;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
}
