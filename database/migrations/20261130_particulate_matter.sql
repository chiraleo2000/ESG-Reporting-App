-- Thailand Clean Air Act (พ.ร.บ. อากาศสะอาด): PM2.5 & PM10 accounting & monitoring
-- Idempotent migration (safe to run repeatedly on live PostgreSQL instances)

ALTER TABLE activities ADD COLUMN IF NOT EXISTS pm25_kg DECIMAL(20, 6);
ALTER TABLE activities ADD COLUMN IF NOT EXISTS pm10_kg DECIMAL(20, 6);
ALTER TABLE activities ADD COLUMN IF NOT EXISTS pm25_emission_factor DECIMAL(20, 10);
ALTER TABLE activities ADD COLUMN IF NOT EXISTS pm10_emission_factor DECIMAL(20, 10);
ALTER TABLE activities ADD COLUMN IF NOT EXISTS control_technology VARCHAR(50) DEFAULT 'none';
ALTER TABLE activities ADD COLUMN IF NOT EXISTS pm25_control_efficiency DECIMAL(5, 2) DEFAULT 0;
ALTER TABLE activities ADD COLUMN IF NOT EXISTS pm10_control_efficiency DECIMAL(5, 2) DEFAULT 0;
ALTER TABLE activities ADD COLUMN IF NOT EXISTS pm_estimation_method VARCHAR(50);

CREATE TABLE IF NOT EXISTS particulate_measurements (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  station_name VARCHAR(255) NOT NULL,
  measurement_type VARCHAR(30) NOT NULL DEFAULT 'ambient_24h',
  pm25_ug_m3 DECIMAL(12, 4),
  pm10_ug_m3 DECIMAL(12, 4),
  stack_pm_mg_nm3 DECIMAL(12, 4),
  stack_flow_nm3_hr DECIMAL(14, 4),
  operating_hours DECIMAL(10, 2),
  pm25_kg_estimated DECIMAL(20, 6),
  pm10_kg_estimated DECIMAL(20, 6),
  control_technology VARCHAR(50) DEFAULT 'none',
  data_source VARCHAR(100) DEFAULT 'manual',
  period_start DATE,
  period_end DATE,
  notes TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pm_measurements_project_created
  ON particulate_measurements(project_id, created_at DESC);
