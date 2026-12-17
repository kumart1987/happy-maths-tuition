-- 003_seed_defaults.sql: Default WhatsApp templates & centre settings (Section 8.3 & 9.4)

INSERT INTO message_templates (key, name, body, active)
VALUES
  ('holiday_notice', 'Holiday notice', E'Dear all,\nHMT {title} holidays start from ({from} to {to}) {days} tuition  will be closed on these {n}days..\n\nNote: Regular Classes will be resuming on *{resume}*as usual timings \n🙏🏻Thank you!\n😊Happy learning\nRegards,\nHMT', true),
  ('general_notice', 'General notice', E'Dear {name},\n\nPlease note: \n🙏🏻Thank you!\n😊Happy learning\nRegards,\nHMT', true),
  ('new_homework', 'New homework', E'Dear {name},\n\nNew homework for {student_name}: {homework}. Please submit in the HMT app.\n\n🙏🏻Thank you!\n😊Happy learning\nRegards,\nHMT', true),
  ('absent', 'Absent', E'Dear {name},\n\n{student_name} was absent for class on {date}. Please let us know the reason.\n\n🙏🏻Thank you!\n😊Happy learning\nRegards,\nHMT', true),
  ('fee_reminder', 'Fee reminder', E'Dear {name},\n\nThe fee of ₹{amount} for {student_name} is pending. Please ignore if already paid.\n\n🙏🏻Thank you!\n😊Happy learning\nRegards,\nHMT', true)
ON CONFLICT (key) DO NOTHING;

INSERT INTO settings (key, value)
VALUES
  ('centre_name', '"Happy Maths Tuition"'::jsonb),
  ('whatsapp_mode', '"click_to_send"'::jsonb),
  ('currency', '"INR"'::jsonb),
  ('timezone', '"Asia/Kolkata"'::jsonb)
ON CONFLICT (key) DO NOTHING;
