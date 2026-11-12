-- ==========================================================
-- BusNow: Complete Clean Database Reset & Production Schema
-- Bilkent University Campus Transit System
-- ==========================================================

-- 1. CLEAN RESET: DROP EXISTING OBJECTS
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
DROP FUNCTION IF EXISTS public.handle_new_user() CASCADE;

DROP TABLE IF EXISTS public.active_shifts CASCADE;
DROP TABLE IF EXISTS public.route_stops CASCADE;
DROP TABLE IF EXISTS public.stops CASCADE;
DROP TABLE IF EXISTS public.routes CASCADE;
DROP TABLE IF EXISTS public.profiles CASCADE;

-- 2. ENABLE EXTENSIONS
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS postgis;

-- 3. PROFILES TABLE (Linked to Supabase Auth)
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL DEFAULT 'Bilkent User',
  role TEXT NOT NULL DEFAULT 'passenger' CHECK (role IN ('passenger', 'driver')),
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Automatic trigger to populate profile on user sign-up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', 'Bilkent User'),
    COALESCE(NEW.raw_user_meta_data->>'role', 'passenger')
  )
  ON CONFLICT (id) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    role = EXCLUDED.role;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT OR UPDATE ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 4. ROUTES TABLE
CREATE TABLE public.routes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  code TEXT UNIQUE NOT NULL,
  color TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 5. STOPS TABLE (Stores numeric coordinates and PostGIS point)
CREATE TABLE public.stops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  location GEOMETRY(Point, 4326),
  geofence_radius_meters INT DEFAULT 40,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 6. ROUTE_STOPS TABLE (Sequence order of stops for each route)
CREATE TABLE public.route_stops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id UUID NOT NULL REFERENCES public.routes(id) ON DELETE CASCADE,
  stop_id UUID NOT NULL REFERENCES public.stops(id) ON DELETE CASCADE,
  stop_sequence INT NOT NULL,
  UNIQUE(route_id, stop_sequence)
);

-- 7. ACTIVE_SHIFTS TABLE (Active drivers on duty)
CREATE TABLE public.active_shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id UUID NOT NULL REFERENCES public.routes(id) ON DELETE CASCADE,
  bus_number TEXT NOT NULL DEFAULT 'Bus #101',
  is_active BOOLEAN NOT NULL DEFAULT true,
  driver_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ DEFAULT now(),
  ended_at TIMESTAMPTZ
);

-- 8. ROW LEVEL SECURITY (RLS)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.route_stops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.active_shifts ENABLE ROW LEVEL SECURITY;

-- Read policies (Public / Anonymous read for campus transit information)
CREATE POLICY "Public read profiles" ON public.profiles FOR SELECT USING (true);
CREATE POLICY "Public read routes" ON public.routes FOR SELECT USING (true);
CREATE POLICY "Public read stops" ON public.stops FOR SELECT USING (true);
CREATE POLICY "Public read route_stops" ON public.route_stops FOR SELECT USING (true);
CREATE POLICY "Public read active_shifts" ON public.active_shifts FOR SELECT USING (true);

-- Write policies
CREATE POLICY "Users can manage own profile" ON public.profiles FOR ALL USING (auth.uid() = id);
CREATE POLICY "Manage active shifts" ON public.active_shifts FOR ALL USING (true) WITH CHECK (true);

-- 9. CONFIGURE SUPABASE REALTIME
-- Enable Realtime events for active_shifts so passengers receive shift start/stop automatically
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'active_shifts'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.active_shifts;
  END IF;
END $$;

-- 10. REAL BILKENT TRANSIT DATA

-- A. Insert Routes
INSERT INTO public.routes (id, name, code, color) VALUES
  ('11111111-1111-1111-1111-111111111111', 'Main Campus Ring', 'MAIN_RING', '#1E40AF'),
  ('22222222-2222-2222-2222-222222222222', 'East Campus Ring', 'EAST_RING', '#15803D'),
  ('33333333-3333-3333-3333-333333333333', 'Tunus Express', 'TUNUS_EXPRESS', '#DC2626')
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  code = EXCLUDED.code,
  color = EXCLUDED.color;

-- B. Insert Stops (Real Bilkent Locations with valid hex UUIDs)
INSERT INTO public.stops (id, name, latitude, longitude, location, geofence_radius_meters) VALUES
  -- Tunus Express Official Stops
  ('da000000-0000-0000-0000-000000000001', '1st Stop (Doğu Kampüs)', 39.872170, 32.764528, ST_SetSRID(ST_MakePoint(32.764528, 39.872170), 4326), 40),
  ('da000000-0000-0000-0000-000000000002', '2nd Stop (Doğu Çıkış)', 39.870792, 32.763601, ST_SetSRID(ST_MakePoint(32.763601, 39.870792), 4326), 35),
  ('da000000-0000-0000-0000-000000000003', '3rd Stop (Merkez Kampüs)', 39.865234, 32.748407, ST_SetSRID(ST_MakePoint(32.748407, 39.865234), 4326), 40),
  ('da000000-0000-0000-0000-000000000004', '4th Stop (ODTÜ / D200)', 39.908414, 32.782387, ST_SetSRID(ST_MakePoint(32.782387, 39.908414), 4326), 45),
  ('da000000-0000-0000-0000-000000000005', '5th Stop (Söğütözü / Armada)', 39.911591, 32.810110, ST_SetSRID(ST_MakePoint(32.810110, 39.911591), 4326), 45),
  ('da000000-0000-0000-0000-000000000006', '6th Stop (AŞTİ / Bahçelievler)', 39.916296, 32.815139, ST_SetSRID(ST_MakePoint(32.815139, 39.916296), 4326), 45),
  ('da000000-0000-0000-0000-000000000007', '7th Stop (Tunus Caddesi)', 39.909915, 32.857616, ST_SetSRID(ST_MakePoint(32.857616, 39.909915), 4326), 50),

  -- Main Campus Ring Stops
  ('ba000000-0000-0000-0000-000000000001', 'Merkez Kampüs (Rektörlük)', 39.865234, 32.748407, ST_SetSRID(ST_MakePoint(32.748407, 39.865234), 4326), 40),
  ('ba000000-0000-0000-0000-000000000002', 'Bilkent Kütüphane', 39.867910, 32.749820, ST_SetSRID(ST_MakePoint(32.749820, 39.867910), 4326), 40),
  ('ba000000-0000-0000-0000-000000000003', 'Mühendislik Fakültesi (EE / EA)', 39.870240, 32.750510, ST_SetSRID(ST_MakePoint(32.750510, 39.870240), 4326), 40),
  ('ba000000-0000-0000-0000-000000000004', 'Merkez Yurtlar (76-78)', 39.873210, 32.752150, ST_SetSRID(ST_MakePoint(32.752150, 39.873210), 4326), 40),
  ('ba000000-0000-0000-0000-000000000005', 'Merkez Spor Salonu', 39.871520, 32.747040, ST_SetSRID(ST_MakePoint(32.747040, 39.871520), 4326), 40),
  ('ba000000-0000-0000-0000-000000000006', 'İktisadi ve İdari Bilimler (FEASS)', 39.866530, 32.746210, ST_SetSRID(ST_MakePoint(32.746210, 39.866530), 4326), 40),
  ('ba000000-0000-0000-0000-000000000007', 'Merkez Nizamiye', 39.864100, 32.749500, ST_SetSRID(ST_MakePoint(32.749500, 39.864100), 4326), 40),

  -- East Campus Ring Stops
  ('ea000000-0000-0000-0000-000000000001', 'Doğu Kampüs Giriş', 39.872170, 32.764528, ST_SetSRID(ST_MakePoint(32.764528, 39.872170), 4326), 40),
  ('ea000000-0000-0000-0000-000000000002', 'Hazırlık Okulu (N Binası)', 39.873520, 32.766120, ST_SetSRID(ST_MakePoint(32.766120, 39.873520), 4326), 40),
  ('ea000000-0000-0000-0000-000000000003', 'Doğu Yurtlar Bölgesi (90-93)', 39.871050, 32.767540, ST_SetSRID(ST_MakePoint(32.767540, 39.871050), 4326), 40),
  ('ea000000-0000-0000-0000-000000000004', 'Doğu Spor Salonu', 39.869820, 32.765510, ST_SetSRID(ST_MakePoint(32.765510, 39.869820), 4326), 40),
  ('ea000000-0000-0000-0000-000000000005', 'Doğu Kampüs Çıkış', 39.870792, 32.763601, ST_SetSRID(ST_MakePoint(32.763601, 39.870792), 4326), 35)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  latitude = EXCLUDED.latitude,
  longitude = EXCLUDED.longitude,
  location = EXCLUDED.location,
  geofence_radius_meters = EXCLUDED.geofence_radius_meters;

-- C. Map Route Stops (Tunus Express Sequence)
INSERT INTO public.route_stops (route_id, stop_id, stop_sequence) VALUES
  ('33333333-3333-3333-3333-333333333333', 'da000000-0000-0000-0000-000000000001', 1),
  ('33333333-3333-3333-3333-333333333333', 'da000000-0000-0000-0000-000000000002', 2),
  ('33333333-3333-3333-3333-333333333333', 'da000000-0000-0000-0000-000000000003', 3),
  ('33333333-3333-3333-3333-333333333333', 'da000000-0000-0000-0000-000000000004', 4),
  ('33333333-3333-3333-3333-333333333333', 'da000000-0000-0000-0000-000000000005', 5),
  ('33333333-3333-3333-3333-333333333333', 'da000000-0000-0000-0000-000000000006', 6),
  ('33333333-3333-3333-3333-333333333333', 'da000000-0000-0000-0000-000000000007', 7),

  -- Main Campus Ring Sequence
  ('11111111-1111-1111-1111-111111111111', 'ba000000-0000-0000-0000-000000000001', 1),
  ('11111111-1111-1111-1111-111111111111', 'ba000000-0000-0000-0000-000000000002', 2),
  ('11111111-1111-1111-1111-111111111111', 'ba000000-0000-0000-0000-000000000003', 3),
  ('11111111-1111-1111-1111-111111111111', 'ba000000-0000-0000-0000-000000000004', 4),
  ('11111111-1111-1111-1111-111111111111', 'ba000000-0000-0000-0000-000000000005', 5),
  ('11111111-1111-1111-1111-111111111111', 'ba000000-0000-0000-0000-000000000006', 6),
  ('11111111-1111-1111-1111-111111111111', 'ba000000-0000-0000-0000-000000000007', 7),

  -- East Campus Ring Sequence
  ('22222222-2222-2222-2222-222222222222', 'ea000000-0000-0000-0000-000000000001', 1),
  ('22222222-2222-2222-2222-222222222222', 'ea000000-0000-0000-0000-000000000002', 2),
  ('22222222-2222-2222-2222-222222222222', 'ea000000-0000-0000-0000-000000000003', 3),
  ('22222222-2222-2222-2222-222222222222', 'ea000000-0000-0000-0000-000000000004', 4),
  ('22222222-2222-2222-2222-222222222222', 'ea000000-0000-0000-0000-000000000005', 5)
ON CONFLICT (route_id, stop_sequence) DO UPDATE SET
  stop_id = EXCLUDED.stop_id;
