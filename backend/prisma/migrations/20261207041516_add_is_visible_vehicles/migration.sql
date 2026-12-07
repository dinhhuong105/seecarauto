-- M04-02 Step 1d (Q-02(a) ĐÃ QUYẾT): thêm is_visible cho 3 bảng vehicles.
-- CHỈ 3 câu ADD COLUMN này. Prisma migrate dev --create-only đã sinh thêm:
--   (1) DROP INDEX "vehicle_applications_unique_config" và
--   (2) ALTER ... "updated_at" DROP DEFAULT trên 13 bảng,
-- nhưng cả hai đều là drift CÓ SẴN giữa schema.prisma và các migration cũ,
-- KHÔNG thuộc phạm vi Step 1d, và áp dụng chúng sẽ phá dữ liệu/hành vi:
--   (1) index unique (model_id, generation_id, variant_id, year) NULLS NOT DISTINCT
--       do migration init 20261126152122_init:635 tạo bằng raw SQL; schema.prisma
--       không khai @@unique tương ứng nên Prisma coi là thừa. DROP nó sẽ mất
--       bảo vệ duy nhất của fitment (xem plan §1.2).
--   (2) DEFAULT CURRENT_TIMESTAMP trên updated_at do migration
--       20261127020636_add_uuid_and_updated_at_defaults cố tình thêm (Prisma
--       @updatedAt không sinh DB default ở 6.19.3, INSERT SQL trực tiếp thiếu
--       updated_at sẽ lỗi). DROP các default này sẽ tái phát lỗi đó.
-- Vì vậy SQL được rút gọn tay về đúng 3 ADD COLUMN theo plan §8 Step 1d;
-- drift trên vẫn tồn tại sau Step 1d và được ghi nhận là GAP trong
-- step1d-report.md để ChatGPT quyết định ở task riêng, không sửa lén ở đây.

-- AlterTable
ALTER TABLE "vehicle_models" ADD COLUMN "is_visible" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "vehicle_generations" ADD COLUMN "is_visible" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "vehicle_variants" ADD COLUMN "is_visible" BOOLEAN NOT NULL DEFAULT true;
