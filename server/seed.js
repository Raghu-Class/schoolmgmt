const bcrypt = require('bcryptjs');
const { db, setSetting } = require('./db');

function seed() {
  const hasUsers = db.prepare('SELECT COUNT(*) c FROM users').get().c > 0;
  if (hasUsers) return false;

  // All demo dates are relative to "today" so the demo always looks alive.
  const dstr = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toISOString().slice(0, 10); };
  const dts = (offset, time = '10:00') => dstr(offset) + ' ' + time;
  const monthOffset = (m, day) => { const d = new Date(); d.setMonth(d.getMonth() + m); d.setDate(day); return d.toISOString().slice(0, 10); };

  const hash = (pw) => bcrypt.hashSync(pw, 10);
  const insertUser = db.prepare('INSERT INTO users (username, password_hash, role, name, email, phone) VALUES (?,?,?,?,?,?)');

  // --- Users -------------------------------------------------------------
  const adminId = insertUser.run('admin', hash('admin123'), 'admin', 'Dr. Sarah Mitchell', 'admin@greenfield.edu', '+91 98490 00001').lastInsertRowid;

  // --- Staff -------------------------------------------------------------
  const insertStaff = db.prepare(`INSERT INTO staff (emp_no, name, staff_type, designation, subject, qualification, phone, email, joining_date, salary, user_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  const teacherData = [
    ['EMP001', 'Rajesh Kumar', 'Mathematics', 'M.Sc Mathematics, B.Ed', '+91 98490 10001', 'rajesh.k@greenfield.edu', '2018-06-01', 58000, 'teacher'],
    ['EMP002', 'Priya Sharma', 'English', 'M.A English, B.Ed', '+91 98490 10002', 'priya.s@greenfield.edu', '2019-04-15', 55000, 'teacher2'],
    ['EMP003', 'Anil Verma', 'Science', 'M.Sc Physics, B.Ed', '+91 98490 10003', 'anil.v@greenfield.edu', '2017-06-20', 60000, 'teacher3'],
    ['EMP004', 'Meena Iyer', 'Social Studies', 'M.A History, B.Ed', '+91 98490 10004', 'meena.i@greenfield.edu', '2020-07-01', 52000, null],
    ['EMP005', 'David Thomas', 'Computer Science', 'M.Tech CSE', '+91 98490 10005', 'david.t@greenfield.edu', '2021-01-10', 62000, null],
    ['EMP006', 'Lakshmi Nair', 'Hindi', 'M.A Hindi, B.Ed', '+91 98490 10006', 'lakshmi.n@greenfield.edu', '2016-06-05', 50000, null],
  ];
  const teacherIds = [];
  for (const [emp, name, subject, qual, phone, email, joined, salary, uname] of teacherData) {
    let uid = null;
    if (uname) uid = insertUser.run(uname, hash('teacher123'), 'teacher', name, email, phone).lastInsertRowid;
    teacherIds.push(insertStaff.run(emp, name, 'teaching', 'Senior Teacher', subject, qual, phone, email, joined, salary, uid).lastInsertRowid);
  }
  const staffUserId = insertUser.run('staff', hash('staff123'), 'staff', 'Kavitha Reddy', 'office@greenfield.edu', '+91 98490 20001').lastInsertRowid;
  insertStaff.run('EMP007', 'Kavitha Reddy', 'non_teaching', 'Office Administrator', null, 'MBA', '+91 98490 20001', 'office@greenfield.edu', '2015-03-01', 45000, staffUserId);
  insertStaff.run('EMP008', 'Ramesh Goud', 'non_teaching', 'Accountant', null, 'B.Com', '+91 98490 20002', 'accounts@greenfield.edu', '2019-08-12', 42000, null);
  insertStaff.run('EMP009', 'Suresh Yadav', 'non_teaching', 'Transport In-charge', null, 'Intermediate', '+91 98490 20003', 'transport@greenfield.edu', '2020-02-01', 35000, null);
  insertStaff.run('EMP010', 'Farah Khan', 'non_teaching', 'Librarian', null, 'M.Lib', '+91 98490 20004', 'library@greenfield.edu', '2021-06-15', 38000, null);

  // --- Classes & subjects --------------------------------------------------
  const insertClass = db.prepare('INSERT INTO classes (name, section, class_teacher_id, capacity) VALUES (?,?,?,?)');
  const classDefs = [
    ['Grade 6', 'A', teacherIds[0]], ['Grade 7', 'A', teacherIds[1]],
    ['Grade 8', 'A', teacherIds[2]], ['Grade 9', 'A', teacherIds[3]],
    ['Grade 10', 'A', teacherIds[4]],
  ];
  const classIds = classDefs.map(([n, s, t]) => insertClass.run(n, s, t, 40).lastInsertRowid);

  const insertSubject = db.prepare('INSERT INTO subjects (name, code, class_id, teacher_id) VALUES (?,?,?,?)');
  const subjectNames = [
    ['Mathematics', 'MATH', 0], ['English', 'ENG', 1], ['Science', 'SCI', 2],
    ['Social Studies', 'SOC', 3], ['Computer Science', 'CS', 4], ['Hindi', 'HIN', 5],
  ];
  const subjectIds = {}; // classId -> [subjectIds]
  for (const cid of classIds) {
    subjectIds[cid] = [];
    for (const [name, code, ti] of subjectNames) {
      subjectIds[cid].push(insertSubject.run(name, code, cid, teacherIds[ti]).lastInsertRowid);
    }
  }

  // --- Curriculum units ------------------------------------------------------
  const insertUnit = db.prepare('INSERT INTO curriculum_units (subject_id, title, description, order_no, planned_start, planned_end, status) VALUES (?,?,?,?,?,?,?)');
  const unitTitles = {
    Mathematics: ['Number Systems', 'Algebraic Expressions', 'Geometry Fundamentals', 'Mensuration', 'Statistics & Probability'],
    English: ['Prose: Contemporary Literature', 'Poetry Appreciation', 'Grammar & Composition', 'Creative Writing', 'Drama & Communication'],
    Science: ['Matter and Its States', 'Cell Structure & Functions', 'Force and Motion', 'Light and Sound', 'Chemical Reactions'],
    'Social Studies': ['Ancient Civilizations', 'Indian Geography', 'The Constitution', 'Economics Basics', 'Modern World History'],
    'Computer Science': ['Computer Fundamentals', 'Introduction to Programming', 'Data & Spreadsheets', 'Web Basics', 'Digital Citizenship'],
    Hindi: ['गद्य साहित्य', 'पद्य साहित्य', 'व्याकरण', 'निबंध लेखन', 'पत्र लेखन'],
  };
  const statuses = ['completed', 'completed', 'in_progress', 'planned', 'planned'];
  for (const cid of classIds) {
    for (let si = 0; si < subjectNames.length; si++) {
      const subId = subjectIds[cid][si];
      const titles = unitTitles[subjectNames[si][0]];
      titles.forEach((t, i) => {
        insertUnit.run(subId, t, `Unit ${i + 1} covering ${t.toLowerCase()} as per the academic plan.`, i + 1,
          monthOffset(i - 2, 1), monthOffset(i - 2, 28), statuses[i]);
      });
    }
  }

  // --- Students & parents ---------------------------------------------------
  const insertStudent = db.prepare(`INSERT INTO students (admission_no, name, dob, gender, blood_group, class_id, parent_user_id, parent_name, parent_phone, parent_email, address, route_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  const firstNames = ['Aarav','Ananya','Arjun','Diya','Ishaan','Kavya','Krishna','Meera','Aditya','Sneha','Rohan','Nisha','Vikram','Pooja','Karthik','Riya','Sai','Tanvi','Varun','Anjali','Nikhil','Shreya','Manoj','Divya','Harish'];
  const lastNames = ['Sharma','Reddy','Patel','Iyer','Khan','Nair','Gupta','Rao','Das','Menon'];
  const parentUserIds = [];
  let admNo = 1000;
  const studentIds = [];
  let pi = 0;
  for (const cid of classIds) {
    for (let i = 0; i < 8; i++) {
      const fn = firstNames[(pi * 7 + i) % firstNames.length];
      const ln = lastNames[(pi + i) % lastNames.length];
      const studentName = `${fn} ${ln}`;
      const parentName = `${ln === 'Khan' ? 'Imran' : 'Suresh'} ${ln}`;
      const phone = `+91 98${String(45000000 + pi * 137 + i).slice(0, 8)}`;
      let puid = null;
      if (pi < 12) { // first 12 parents get login accounts; parent/parent123 maps to first
        const uname = pi === 0 ? 'parent' : `parent${pi + 1}`;
        puid = insertUser.run(uname, hash('parent123'), 'parent', parentName, `parent${pi + 1}@mail.com`, phone).lastInsertRowid;
        parentUserIds.push(puid);
      }
      const gender = i % 2 === 0 ? 'Male' : 'Female';
      const sid = insertStudent.run(`GF${++admNo}`, studentName, `201${cid % 5}-${String((i % 12) + 1).padStart(2, '0')}-15`, gender,
        ['A+','B+','O+','AB+'][i % 4], cid, puid, parentName, phone, `parent${pi}@mail.com`,
        `${100 + pi}, Green Valley Layout, Hyderabad`, (pi % 3) + 1).lastInsertRowid;
      studentIds.push({ id: sid, class_id: cid, parent_user_id: puid });
      pi++;
    }
  }
  // Link a second child to the demo parent so the parent portal shows two children
  const demoParentId = parentUserIds[0];
  const extraSid = insertStudent.run(`GF${++admNo}`, 'Aisha ' + lastNames[0], '2016-03-22', 'Female', 'B+', classIds[1], demoParentId,
    'Suresh ' + lastNames[0], '+91 98450 00001', 'parent1@mail.com', '100, Green Valley Layout, Hyderabad', 2).lastInsertRowid;
  studentIds.push({ id: extraSid, class_id: classIds[1], parent_user_id: demoParentId });

  // --- Admissions pipeline ----------------------------------------------------
  const insertAdmission = db.prepare(`INSERT INTO admissions (applicant_name, dob, gender, grade_applied, parent_name, parent_phone, parent_email, address, previous_school, status, notes, applied_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  const admSeed = [
    ['Rahul Menon', '2017-05-10', 'Male', 'Grade 6', 'Vinod Menon', '+91 98111 22334', 'vinod.m@mail.com', '12, Lake View Rd', 'Little Scholars School', 'applied', null, dts(-3, '09:30')],
    ['Sara Ali', '2016-08-21', 'Female', 'Grade 7', 'Feroz Ali', '+91 98222 33445', 'feroz.a@mail.com', '88, Hill Colony', 'St. Marys High School', 'under_review', 'Documents verified', dts(-8, '11:00')],
    ['Dev Patel', '2015-01-15', 'Male', 'Grade 8', 'Nilesh Patel', '+91 98333 44556', 'nilesh.p@mail.com', '45, Sunrise Apt', 'Gyan Public School', 'interview', 'Interview scheduled this week', dts(-15, '14:15')],
    ['Ira Chatterjee', '2014-11-02', 'Female', 'Grade 9', 'Arnab Chatterjee', '+91 98444 55667', 'arnab.c@mail.com', '7, Park Street', 'DPS North', 'approved', 'Awaiting fee payment', dts(-23, '10:00')],
    ['Kabir Singh', '2017-12-30', 'Male', 'Grade 6', 'Harpal Singh', '+91 98555 66778', 'harpal.s@mail.com', '221, MG Road', null, 'rejected', 'Age criteria not met', dts(-31, '16:45')],
    ['Zoya Khan', '2016-04-18', 'Female', 'Grade 7', 'Salman Khan', '+91 98666 77889', 'salman.k@mail.com', '9, Garden Colony', 'City International', 'applied', null, dts(-1, '13:20')],
  ];
  for (const a of admSeed) insertAdmission.run(...a);

  // --- Exam terms, exams & marks --------------------------------------------
  const insertTerm = db.prepare('INSERT INTO exam_terms (name, academic_year, start_date, end_date, status) VALUES (?,?,?,?,?)');
  const term1 = insertTerm.run('Term 1 - Mid Term', '2025-26', dstr(-65), dstr(-50), 'completed').lastInsertRowid;
  const term2 = insertTerm.run('Term 2 - Final', '2025-26', dstr(20), dstr(40), 'upcoming').lastInsertRowid;

  const insertExam = db.prepare('INSERT INTO exams (term_id, class_id, subject_id, date, max_marks) VALUES (?,?,?,?,?)');
  const insertMark = db.prepare('INSERT INTO marks (exam_id, student_id, marks_obtained) VALUES (?,?,?)');
  const rnd = (seed) => { let x = seed; return () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; }; };
  const rand = rnd(42);
  for (const cid of classIds) {
    subjectIds[cid].forEach((sid, si) => {
      const examId = insertExam.run(term1, cid, sid, dstr(-64 + si), 100).lastInsertRowid;
      for (const st of studentIds.filter(s => s.class_id === cid)) {
        insertMark.run(examId, st.id, Math.round(35 + rand() * 65));
      }
      if (si < 3) insertExam.run(term2, cid, sid, dstr(21 + si), 100);
    });
  }

  // --- Attendance (last 10 school days for students, staff) -----------------
  const insertAttS = db.prepare('INSERT OR IGNORE INTO attendance_student (student_id, class_id, date, status, marked_by) VALUES (?,?,?,?,?)');
  const insertAttT = db.prepare('INSERT OR IGNORE INTO attendance_staff (staff_id, date, status, marked_by) VALUES (?,?,?,?)');
  const days = [];
  for (let off = -2; days.length < 10; off--) {
    const d = new Date(); d.setDate(d.getDate() + off);
    if (d.getDay() !== 0 && d.getDay() !== 6) days.push(d.toISOString().slice(0, 10));
  }
  for (const day of days) {
    for (const st of studentIds) {
      const r = rand();
      insertAttS.run(st.id, st.class_id, day, r < 0.92 ? 'present' : r < 0.97 ? 'absent' : 'late', teacherIds[0]);
    }
    for (const tid of teacherIds) {
      insertAttT.run(tid, day, rand() < 0.95 ? 'present' : 'leave', adminId);
    }
  }

  // --- Fees ------------------------------------------------------------------
  const insertFeeStruct = db.prepare('INSERT INTO fee_structures (name, class_id, amount, frequency) VALUES (?,?,?,?)');
  for (const cid of classIds) {
    insertFeeStruct.run('Tuition Fee', cid, 18000, 'term');
    insertFeeStruct.run('Transport Fee', cid, 6000, 'term');
    insertFeeStruct.run('Activity Fee', cid, 2500, 'annual');
  }
  const insertInvoice = db.prepare('INSERT INTO fee_invoices (student_id, title, term, amount, due_date, status, created_at) VALUES (?,?,?,?,?,?,?)');
  const insertPayment = db.prepare('INSERT INTO fee_payments (invoice_id, amount, method, receipt_no, paid_at, received_by) VALUES (?,?,?,?,?,?)');
  let receipt = 5000;
  for (const st of studentIds) {
    const invId = insertInvoice.run(st.id, 'Tuition Fee - Term 2', 'Term 2', 18000, dstr(26), 'pending', dts(-18, '10:00')).lastInsertRowid;
    const r = rand();
    if (r < 0.55) {
      insertPayment.run(invId, 18000, ['upi','card','bank_transfer'][Math.floor(rand()*3)], `RCP${++receipt}`, dts(-10, '11:30'), adminId);
      db.prepare("UPDATE fee_invoices SET status='paid' WHERE id=?").run(invId);
    } else if (r < 0.75) {
      insertPayment.run(invId, 9000, 'cash', `RCP${++receipt}`, dts(-8, '09:15'), adminId);
      db.prepare("UPDATE fee_invoices SET status='partial' WHERE id=?").run(invId);
    } else if (r < 0.85) {
      db.prepare("UPDATE fee_invoices SET status='overdue', due_date=? WHERE id=?").run(dstr(-9), invId);
    }
  }

  // --- Transport -------------------------------------------------------------
  const insertRoute = db.prepare('INSERT INTO routes (name, vehicle_no, driver_name, driver_phone, attendant_name, attendant_phone, capacity) VALUES (?,?,?,?,?,?,?)');
  const insertStop = db.prepare('INSERT INTO route_stops (route_id, name, pickup_time, drop_time, fare, order_no) VALUES (?,?,?,?,?,?)');
  const r1 = insertRoute.run('Route 1 - North', 'TS 09 UA 4521', 'Mohan Das', '+91 98700 11111', 'Sita Bai', '+91 98700 11112', 45).lastInsertRowid;
  const r2 = insertRoute.run('Route 2 - South', 'TS 09 UA 4522', 'Abdul Rahim', '+91 98700 22222', 'Geeta', '+91 98700 22223', 40).lastInsertRowid;
  const r3 = insertRoute.run('Route 3 - East', 'TS 09 UA 4523', 'Peter D\'Souza', '+91 98700 33333', 'Lata', '+91 98700 33334', 45).lastInsertRowid;
  const stops = {
    [r1]: [['KPHB Colony','07:10','16:40',1200,1],['Kukatpally','07:20','16:30',1200,2],['Miyapur','07:35','16:15',1500,3],['School Campus','08:05','15:45',0,4]],
    [r2]: [['Mehdipatnam','07:05','16:45',1500,1],['Tolichowki','07:20','16:30',1200,2],['Shaikpet','07:35','16:15',1000,3],['School Campus','08:05','15:45',0,4]],
    [r3]: [['Uppal','07:10','16:40',1000,1],['Habsiguda','07:25','16:25',1200,2],['Tarnaka','07:40','16:10',1200,3],['School Campus','08:05','15:45',0,4]],
  };
  for (const [rid, list] of Object.entries(stops)) for (const s of list) insertStop.run(rid, ...s);
  db.prepare('UPDATE students SET route_id = ? WHERE id % 3 = 0').run(r1);
  db.prepare('UPDATE students SET route_id = ? WHERE id % 3 = 1').run(r2);
  db.prepare('UPDATE students SET route_id = ? WHERE id % 3 = 2').run(r3);

  // --- Activities --------------------------------------------------------------
  const insertAct = db.prepare('INSERT INTO activities (title, type, description, date, venue, coordinator_id, status) VALUES (?,?,?,?,?,?,?)');
  const acts = [
    ['Annual Science Exhibition', 'academic', 'Students present working models and experiments.', dstr(23), 'Main Auditorium', teacherIds[2], 'upcoming'],
    ['Inter-House Cricket Tournament', 'sport', 'Knockout tournament between the four houses.', dstr(9), 'School Ground', teacherIds[0], 'upcoming'],
    ['Debate Club - Weekly Meet', 'club', 'Topic: AI in education.', dstr(2), 'Room 204', teacherIds[1], 'upcoming'],
    ['Diwali Cultural Fest', 'cultural', 'Music, dance and drama performances.', dstr(-12), 'Open Air Theatre', teacherIds[5], 'completed'],
    ['Field Trip - Science Museum', 'trip', 'Grade 8 visit to the Birla Science Museum.', dstr(16), 'Birla Museum', teacherIds[3], 'upcoming'],
  ];
  const actIds = acts.map(a => insertAct.run(...a).lastInsertRowid);
  const insertPart = db.prepare('INSERT OR IGNORE INTO activity_participants (activity_id, student_id, role, result) VALUES (?,?,?,?)');
  studentIds.slice(0, 10).forEach((st, i) => insertPart.run(actIds[3], st.id, i < 2 ? 'lead' : 'participant', i === 0 ? 'Best Performer' : null));
  studentIds.slice(5, 15).forEach((st) => insertPart.run(actIds[0], st.id, 'participant', null));

  // --- Announcements -----------------------------------------------------------
  const insertAnn = db.prepare('INSERT INTO announcements (title, body, audience, created_by) VALUES (?,?,?,?)');
  insertAnn.run('Parent-Teacher Meeting', 'PTM for all classes on the last Saturday of this month, 9 AM to 1 PM. Parents are requested to meet the class teachers.', 'parents', adminId);
  insertAnn.run('Term 2 Fee Reminder', 'Term 2 tuition fee is due by Dec 15. Kindly pay online or at the accounts office.', 'parents', adminId);
  insertAnn.run('Staff Meeting', 'Monthly staff meeting on Friday at 3:45 PM in the conference room.', 'teachers', adminId);

  // --- Settings / branding -------------------------------------------------------
  const defaults = {
    school_name: 'Greenfield International School',
    tagline: 'Nurturing minds. Building character.',
    address: 'Plot 42, Knowledge Park, Hyderabad, Telangana 500039',
    phone: '+91 40 4567 8900',
    email: 'info@greenfield.edu',
    website: 'https://greenfield.edu',
    logo: '/img/default-logo.png',
    primary_color: '#1e40af',
    secondary_color: '#0f766e',
    accent_color: '#f59e0b',
    sidebar_color: '#0f172a',
    font_family: 'Inter',
    dark_mode: '0',
    academic_year: '2025-26',
    currency: '₹',
    whatsapp_enabled: '1',
  };
  for (const [k, v] of Object.entries(defaults)) setSetting(k, v);

  console.log('Database seeded successfully.');
  return true;
}

if (require.main === module) seed();
module.exports = { seed };
