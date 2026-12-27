-- An old shop database for `scaffold --from-db` (faz-31/01).
CREATE TYPE order_state AS ENUM ('new', 'in progress', 'shipped');
CREATE DOMAIN rating AS int CHECK (VALUE >= 1 AND VALUE <= 5);
CREATE TABLE users (id serial PRIMARY KEY, email varchar(120) NOT NULL UNIQUE, "fullName" text NOT NULL, active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE countries (code char(2) PRIMARY KEY, name varchar(80) NOT NULL);
CREATE TABLE customers (customer_id serial PRIMARY KEY, name varchar(200) NOT NULL, country_code char(2) REFERENCES countries, credit_limit numeric(12,2) DEFAULT 0 CHECK (credit_limit >= 0), kind varchar(10) NOT NULL DEFAULT 'firm' CHECK (kind IN ('firm', 'person')), notes text, account_manager int REFERENCES users ON DELETE SET NULL, birthday date, tags text[], prefs jsonb);
COMMENT ON TABLE customers IS 'Who buys: "firms", and people';
COMMENT ON COLUMN customers.credit_limit IS 'In euro; 0 = pays first';
CREATE TABLE categories (id serial PRIMARY KEY, parent_id int REFERENCES categories, title text NOT NULL);
CREATE TABLE products (id bigserial PRIMARY KEY, sku text NOT NULL, name text NOT NULL, "unitPrice" numeric(10,2) NOT NULL CHECK ("unitPrice" > 0), weight real, stars rating, category_id int NOT NULL REFERENCES categories(id), version int, "limit" int, photo bytea, vat numeric(5,2) DEFAULT 20 CHECK (vat = ANY (ARRAY[0, 10, 20])));
CREATE UNIQUE INDEX products_sku ON products (sku);
CREATE TABLE orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_no varchar(20) NOT NULL UNIQUE, customer_id int NOT NULL REFERENCES customers, state order_state NOT NULL DEFAULT 'new', ordered_on date NOT NULL DEFAULT CURRENT_DATE, ship_by timestamp, shipped_at time, CHECK (ship_by IS NULL OR ship_by::date >= ordered_on));
CREATE TABLE order_items (id serial PRIMARY KEY, order_id uuid NOT NULL REFERENCES orders ON DELETE CASCADE, product_id bigint NOT NULL REFERENCES products, qty int NOT NULL CHECK (qty > 0), price numeric(10,2) NOT NULL, line_total numeric GENERATED ALWAYS AS (qty * price) STORED, UNIQUE (order_id, product_id));
CREATE TABLE payments (id serial PRIMARY KEY, order_id uuid REFERENCES orders, amount numeric(12,2) NOT NULL, paid_on date);
CREATE TABLE product_suppliers (product_id bigint REFERENCES products, customer_id int REFERENCES customers, since date, PRIMARY KEY (product_id, customer_id));
CREATE TABLE stock_moves (year int, no int, product_id bigint REFERENCES products, qty numeric(14,3), PRIMARY KEY (year, no));
CREATE TABLE "Profile Data" (customer_id int PRIMARY KEY REFERENCES customers, "Phone No" text, "size" text CHECK ("size" IN ('S','M','L, wide')));
CREATE TABLE keys_only (id serial PRIMARY KEY);
