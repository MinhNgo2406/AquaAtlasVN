-- Apply the source-checked guidance to unchanged catalog records.

UPDATE fish
   SET data = data || '{"temperature": "20–28°C (mốc OATA cho nhóm guppy và molly)", "ph": "7.0–8.0", "reviewedAt": "2026-12-16", "dataStatus": "reviewed"}'::jsonb
 WHERE id = 'molly'
   AND data @> '{"temperature": "22–28°C (tham khảo nhóm cá đẻ con)", "ph": "7.0–8.2", "dataStatus": "needs-review"}'::jsonb;


UPDATE fish
   SET data = data || '{"temperature": "17–27°C (mốc OATA cho nhóm danio)", "groupSize": "OATA gợi ý nuôi đàn ít nhất 5 con, có khoảng trống để bơi.", "reviewedAt": "2026-12-16", "dataStatus": "reviewed"}'::jsonb
 WHERE id = 'zebra-danio'
   AND data @> '{"temperature": "18–26°C (tham khảo nhóm danio)", "groupSize": "Cá đàn; nuôi từ 5–6 con để phân tán hành vi rượt đuổi.", "dataStatus": "needs-review"}'::jsonb;


UPDATE fish
   SET data = data || '{"temperature": "17–23°C", "ph": "6.5–8.0", "group": "coldwater", "groupSize": "OATA gợi ý nuôi đàn ít nhất 5 con, có khoảng trống để bơi.", "compatibility": "Chọn cá có kích thước tương tự và chịu cùng dải nước. Tránh nuôi với cá vàng lớn có thể ăn cá nhỏ.", "reviewedAt": "2026-12-16", "dataStatus": "reviewed"}'::jsonb
 WHERE id = 'white-cloud-minnow'
   AND data @> '{"temperature": "14–22°C (tham khảo nhóm cá nước mát)", "ph": "6.0–8.0", "group": "tropical", "groupSize": "Cá đàn; nuôi ít nhất 6 con và chừa khoảng bơi.", "compatibility": "Ghép với cá nước mát có kích thước và tính khí tương tự; không ghép bừa với cá nhiệt đới cần nước nóng.", "dataStatus": "needs-review"}'::jsonb;
