-- Update original catalog text while preserving edits made by admins.

UPDATE fish
   SET data = jsonb_set(data, '{tank}', to_jsonb('Mốc 60 L dùng để sàng lọc molly thường; OATA khuyến nghị từ 80 L cho molly vây buồm.'::text))
 WHERE id = 'molly' AND data->>'tank' = 'Từ 60L cho một nhóm nhỏ; thích nước khoáng vừa đến cứng';

UPDATE fish
   SET data = jsonb_set(data, '{tank}', to_jsonb('Bể cao; OATA gợi ý tính khoảng 40 L cho mỗi cá trưởng thành trong đàn.'::text))
 WHERE id = 'angelfish' AND data->>'tank' = 'Bể cao; khoảng 40L cho mỗi cá trưởng thành trong đàn';

UPDATE fish
   SET data = jsonb_set(data, '{groupSize}', to_jsonb('OATA gợi ý nhóm từ ba con, thường hai cá cái trên một cá đực.'::text))
 WHERE id = 'molly' AND data->>'groupSize' = 'Nuôi nhóm; tỷ lệ cá cái nhiều hơn cá đực giúp giảm rượt đuổi.';
