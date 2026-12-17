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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      consultations: {
        Row: {
          analysis: NonNullable<Json>
          created_at: string
          id: string
          language: string
          mode: string
          notes: string | null
          patient_id: string | null
          symptoms: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          analysis: NonNullable<Json>
          created_at?: string
          id?: string
          language?: string
          mode?: string
          notes?: string | null
          patient_id?: string | null
          symptoms: string
          user_id: string
        }
        Update: {
          analysis?: NonNullable<Json>
          created_at?: string
          id?: string
          language?: string
          mode?: string
          notes?: string | null
          patient_id?: string | null
          symptoms?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "consultations_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      document_processing_jobs: {
        Row: {
          attempt_count: number
          completed_at: string | null
          created_at: string
          error_code: string | null
          id: string
          job_type: string
          started_at: string | null
          status: string
          updated_at: string
          version_id: string
        }
        ComputedFields: never
        Insert: {
          attempt_count?: number
          completed_at?: string | null
          created_at?: string
          error_code?: string | null
          id?: string
          job_type: string
          started_at?: string | null
          status?: string
          updated_at?: string
          version_id: string
        }
        Update: {
          attempt_count?: number
          completed_at?: string | null
          created_at?: string
          error_code?: string | null
          id?: string
          job_type?: string
          started_at?: string | null
          status?: string
          updated_at?: string
          version_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_processing_jobs_version_id_fkey"
            columns: ["version_id"]
            isOneToOne: false
            referencedRelation: "medical_document_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      knowledge_audit_logs: {
        Row: {
          action: string
          actor_id: string
          created_at: string
          details: NonNullable<Json>
          entity_id: string | null
          entity_type: string
          id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id: string
          created_at?: string
          details?: NonNullable<Json>
          entity_id?: string | null
          entity_type: string
          id?: string
        }
        Update: {
          action?: string
          actor_id?: string
          created_at?: string
          details?: NonNullable<Json>
          entity_id?: string | null
          entity_type?: string
          id?: string
        }
        Relationships: []
      }
      medical_document_versions: {
        Row: {
          content_sha256: string | null
          document_id: string
          id: string
          review_notes: string
          review_status: string
          reviewed_at: string | null
          reviewed_by: string | null
          storage_path: string
          uploaded_at: string
          uploaded_by: string
          version_label: string
        }
        ComputedFields: never
        Insert: {
          content_sha256?: string | null
          document_id: string
          id?: string
          review_notes?: string
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          storage_path: string
          uploaded_at?: string
          uploaded_by: string
          version_label: string
        }
        Update: {
          content_sha256?: string | null
          document_id?: string
          id?: string
          review_notes?: string
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          storage_path?: string
          uploaded_at?: string
          uploaded_by?: string
          version_label?: string
        }
        Relationships: [
          {
            foreignKeyName: "medical_document_versions_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "medical_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      medical_documents: {
        Row: {
          author_publisher: string
          created_at: string
          created_by: string
          deidentified: boolean
          document_type: string
          expires_at: string | null
          id: string
          license_information: string
          publication_date: string | null
          review_due_date: string | null
          rights_reviewed: boolean
          source_id: string | null
          source_url: string | null
          specialty_id: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          author_publisher?: string
          created_at?: string
          created_by: string
          deidentified?: boolean
          document_type: string
          expires_at?: string | null
          id?: string
          license_information: string
          publication_date?: string | null
          review_due_date?: string | null
          rights_reviewed?: boolean
          source_id?: string | null
          source_url?: string | null
          specialty_id: string
          title: string
          updated_at?: string
        }
        Update: {
          author_publisher?: string
          created_at?: string
          created_by?: string
          deidentified?: boolean
          document_type?: string
          expires_at?: string | null
          id?: string
          license_information?: string
          publication_date?: string | null
          review_due_date?: string | null
          rights_reviewed?: boolean
          source_id?: string | null
          source_url?: string | null
          specialty_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "medical_documents_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "medical_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "medical_documents_specialty_id_fkey"
            columns: ["specialty_id"]
            isOneToOne: false
            referencedRelation: "medical_specialties"
            referencedColumns: ["specialty_id"]
          },
        ]
      }
      medical_sources: {
        Row: {
          created_at: string
          created_by: string
          id: string
          license_information: string
          name: string
          provenance_notes: string
          publisher: string
          review_notes: string
          review_status: string
          reviewed_at: string | null
          reviewed_by: string | null
          source_url: string | null
          specialty_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          license_information: string
          name: string
          provenance_notes?: string
          publisher?: string
          review_notes?: string
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          source_url?: string | null
          specialty_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          license_information?: string
          name?: string
          provenance_notes?: string
          publisher?: string
          review_notes?: string
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          source_url?: string | null
          specialty_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "medical_sources_specialty_id_fkey"
            columns: ["specialty_id"]
            isOneToOne: false
            referencedRelation: "medical_specialties"
            referencedColumns: ["specialty_id"]
          },
        ]
      }
      medical_specialties: {
        Row: {
          is_active: boolean
          name: string
          sort_order: number
          specialty_id: string
        }
        ComputedFields: never
        Insert: {
          is_active?: boolean
          name: string
          sort_order: number
          specialty_id: string
        }
        Update: {
          is_active?: boolean
          name?: string
          sort_order?: number
          specialty_id?: string
        }
        Relationships: []
      }
      patients: {
        Row: {
          age: number | null
          created_at: string
          gender: string | null
          id: string
          name: string
          phone: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          age?: number | null
          created_at?: string
          gender?: string | null
          id?: string
          name: string
          phone?: string | null
          user_id: string
        }
        Update: {
          age?: number | null
          created_at?: string
          gender?: string | null
          id?: string
          name?: string
          phone?: string | null
          user_id?: string
        }
        Relationships: []
      }
      payments: {
        Row: {
          amount: number
          created_at: string
          currency: string
          id: string
          razorpay_order_id: string | null
          razorpay_payment_id: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          created_at?: string
          currency?: string
          id?: string
          razorpay_order_id?: string | null
          razorpay_payment_id?: string | null
          status: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          currency?: string
          id?: string
          razorpay_order_id?: string | null
          razorpay_payment_id?: string | null
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      radiology_report_analysis_batches: {
        Row: {
          batch_index: number
          created_at: string
          id: string
          image_ids: string[]
          report_data: NonNullable<Json>
          report_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          batch_index: number
          created_at?: string
          id?: string
          image_ids?: string[]
          report_data: NonNullable<Json>
          report_id: string
          user_id: string
        }
        Update: {
          batch_index?: number
          created_at?: string
          id?: string
          image_ids?: string[]
          report_data?: NonNullable<Json>
          report_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "radiology_report_analysis_batches_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "radiology_reports"
            referencedColumns: ["id"]
          },
        ]
      }
      radiology_report_images: {
        Row: {
          analysis_note: string
          created_at: string
          id: string
          mime_type: string
          original_name: string
          rendered_storage_path: string | null
          report_id: string
          size_bytes: number
          sort_order: number
          storage_path: string
          upload_status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          analysis_note?: string
          created_at?: string
          id?: string
          mime_type: string
          original_name: string
          rendered_storage_path?: string | null
          report_id: string
          size_bytes: number
          sort_order?: number
          storage_path: string
          upload_status?: string
          user_id: string
        }
        Update: {
          analysis_note?: string
          created_at?: string
          id?: string
          mime_type?: string
          original_name?: string
          rendered_storage_path?: string | null
          report_id?: string
          size_bytes?: number
          sort_order?: number
          storage_path?: string
          upload_status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "radiology_report_images_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "radiology_reports"
            referencedColumns: ["id"]
          },
        ]
      }
      radiology_report_versions: {
        Row: {
          created_at: string
          id: string
          report_data: NonNullable<Json>
          report_id: string
          source: string
          user_id: string
          version_number: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          report_data: NonNullable<Json>
          report_id: string
          source: string
          user_id: string
          version_number: number
        }
        Update: {
          created_at?: string
          id?: string
          report_data?: NonNullable<Json>
          report_id?: string
          source?: string
          user_id?: string
          version_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "radiology_report_versions_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "radiology_reports"
            referencedColumns: ["id"]
          },
        ]
      }
      radiology_reports: {
        Row: {
          ai_model: string | null
          analysis_completed_images: number
          analysis_lease_expires_at: string | null
          analysis_lease_token: string | null
          analysis_pause_reason: string
          analysis_resume_after: string | null
          analysis_state: string
          analysis_total_images: number
          approved_at: string | null
          body_part: string
          clinical_indication: string
          comparison: string
          consent_confirmed_at: string | null
          created_at: string
          detail_level: string
          examination_type: string
          generation_error: string
          id: string
          language: string
          modality: string
          patient_age: number | null
          patient_id: string | null
          patient_sex: string
          report_data: NonNullable<Json>
          status: string
          template_id: string
          updated_at: string
          user_id: string
          view_sequence: string
        }
        ComputedFields: never
        Insert: {
          ai_model?: string | null
          analysis_completed_images?: number
          analysis_lease_expires_at?: string | null
          analysis_lease_token?: string | null
          analysis_pause_reason?: string
          analysis_resume_after?: string | null
          analysis_state?: string
          analysis_total_images?: number
          approved_at?: string | null
          body_part: string
          clinical_indication?: string
          comparison?: string
          consent_confirmed_at?: string | null
          created_at?: string
          detail_level?: string
          examination_type: string
          generation_error?: string
          id?: string
          language?: string
          modality: string
          patient_age?: number | null
          patient_id?: string | null
          patient_sex?: string
          report_data?: NonNullable<Json>
          status?: string
          template_id: string
          updated_at?: string
          user_id: string
          view_sequence?: string
        }
        Update: {
          ai_model?: string | null
          analysis_completed_images?: number
          analysis_lease_expires_at?: string | null
          analysis_lease_token?: string | null
          analysis_pause_reason?: string
          analysis_resume_after?: string | null
          analysis_state?: string
          analysis_total_images?: number
          approved_at?: string | null
          body_part?: string
          clinical_indication?: string
          comparison?: string
          consent_confirmed_at?: string | null
          created_at?: string
          detail_level?: string
          examination_type?: string
          generation_error?: string
          id?: string
          language?: string
          modality?: string
          patient_age?: number | null
          patient_id?: string | null
          patient_sex?: string
          report_data?: NonNullable<Json>
          status?: string
          template_id?: string
          updated_at?: string
          user_id?: string
          view_sequence?: string
        }
        Relationships: [
          {
            foreignKeyName: "radiology_reports_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          created_at: string
          id: string
          plan_status: string
          razorpay_order_id: string | null
          razorpay_payment_id: string | null
          subscription_end_date: string
          subscription_start_date: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          plan_status?: string
          razorpay_order_id?: string | null
          razorpay_payment_id?: string | null
          subscription_end_date?: string
          subscription_start_date?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          plan_status?: string
          razorpay_order_id?: string | null
          razorpay_payment_id?: string | null
          subscription_end_date?: string
          subscription_start_date?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      trial_devices: {
        Row: {
          created_at: string
          device_id: string
          email: string | null
          id: string
          otp_code: string | null
          otp_expires_at: string | null
          otp_verified: boolean
          paid: boolean
          phone: string
          status: string
          trial_end_date: string | null
          trial_start_date: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          device_id: string
          email?: string | null
          id?: string
          otp_code?: string | null
          otp_expires_at?: string | null
          otp_verified?: boolean
          paid?: boolean
          phone: string
          status?: string
          trial_end_date?: string | null
          trial_start_date?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          device_id?: string
          email?: string | null
          id?: string
          otp_code?: string | null
          otp_expires_at?: string | null
          otp_verified?: boolean
          paid?: boolean
          phone?: string
          status?: string
          trial_end_date?: string | null
          trial_start_date?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          assigned_at: string
          assigned_by: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string
          assigned_by?: string | null
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          assigned_at?: string
          assigned_by?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user"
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
      app_role: ["admin", "moderator", "user"],
    },
  },
} as const
