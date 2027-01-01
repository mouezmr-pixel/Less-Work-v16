#!/usr/bin/env node
/**
 * CLI script to safely reset a manager or user password locally.
 * Usage:
 *   npm run reset-password -- --username manager
 *   npm run reset-password -- -u manager
 *   npm run reset-password -- -u manager -p MyNewPassword2026!
 */
import readline from 'node:readline';
import { db } from '../db.ts';
import { hashPassword, setPassword } from '../auth.ts';

class Prompter {
  private rl: readline.Interface;
  private lineQueue: string[] = [];
  private resolvers: ((val: string) => void)[] = [];

  constructor() {
    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: false,
    });
    this.rl.on('line', (line) => {
      const clean = line.replace(/[\r\n]+$/, '');
      if (this.resolvers.length > 0) {
        const resolve = this.resolvers.shift()!;
        resolve(clean);
      } else {
        this.lineQueue.push(clean);
      }
    });
  }

  ask(query: string): Promise<string> {
    process.stdout.write(query);
    if (this.lineQueue.length > 0) {
      return Promise.resolve(this.lineQueue.shift()!);
    }
    return new Promise((resolve) => {
      this.resolvers.push(resolve);
    });
  }

  close() {
    this.rl.close();
  }
}

async function main() {
  console.log('\n======================================================');
  console.log('🔑 أداة استعادة وإعادة تعيين كلمة المرور (Password Reset Tool)');
  console.log('======================================================\n');

  // Parse arguments
  const args = process.argv.slice(2);
  let username = '';
  let directPassword = '';

  if (args.includes('--help') || args.includes('-h')) {
    console.log('الاستخدام (Usage):');
    console.log('  npm run reset-password -- --username manager');
    console.log('  npm run reset-password -- -u manager -p MyNewPassword2026!\n');
    process.exit(0);
  }

  for (let i = 0; i < args.length; i++) {
    if ((args[i] === '--username' || args[i] === '-u') && args[i + 1]) {
      username = args[i + 1].trim();
      i++;
    } else if (args[i].startsWith('--username=')) {
      username = args[i].split('=')[1].trim();
    } else if ((args[i] === '--password' || args[i] === '-p') && args[i + 1]) {
      directPassword = args[i + 1];
      i++;
    } else if (args[i].startsWith('--password=')) {
      directPassword = args[i].split('=')[1];
    }
  }

  const prompter = new Prompter();

  if (!username) {
    username = (await prompter.ask('أدخل اسم المستخدم (Enter username): ')).trim();
  }

  if (!username) {
    prompter.close();
    console.error('❌ خطأ: اسم المستخدم مطلوب.');
    process.exit(1);
  }

  let password = directPassword;
  if (!password) {
    password = await prompter.ask('أدخل كلمة المرور الجديدة (8 أحرف على الأقل): ');
    if (!password || password.length < 8) {
      prompter.close();
      console.error('❌ خطأ: كلمة المرور يجب أن تتكون من 8 أحرف على الأقل.');
      process.exit(1);
    }

    const confirm = await prompter.ask('أعد إدخال كلمة المرور للتأكيد: ');
    prompter.close();
    if (password !== confirm) {
      console.error('❌ خطأ: كلمتا المرور غير متطابقتين.');
      process.exit(1);
    }
  } else {
    prompter.close();
    if (password.length < 8) {
      console.error('❌ خطأ: كلمة المرور يجب أن تتكون من 8 أحرف على الأقل.');
      process.exit(1);
    }
  }

  console.log('\nجارٍ تحديث قاعدة البيانات...');
  await db.ready();
  const data = db.get();

  const cleanUsername = username.toLowerCase();
  let user = data.users.find((u) => u.username.toLowerCase().trim() === cleanUsername);

  if (user) {
    setPassword(user, password);
    user.isDisabled = false;
  } else {
    // Create new manager account if it does not exist
    user = {
      id: `usr-manager-${Date.now()}`,
      username: username.trim(),
      displayName: 'مسير المكتب (مستعاد)',
      role: 'manager',
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };
    data.users.push(user);
    console.log(`ℹ️ لم يتم العثور على مستخدم سابق باسم '${username}'، تم إنشاء حساب مسير جديد.`);
  }

  // Revoke all active sessions
  data.sessions = [];

  // Log audit entry
  db.logAudit(
    'user',
    user.id,
    'إعادة تعيين كلمة المرور عبر أداة CLI',
    user.displayName,
    `تمت إعادة تعيين كلمة المرور للمستخدم (${user.username}) وإلغاء جميع الجلسات النشطة عبر أداة سطر الأوامر (npm run reset-password)`
  );

  db.save();
  await db.flushOrThrow(); // never announce a password that was not stored

  console.log('\n======================================================');
  console.log(`✅ تم بنجاح تعيين كلمة المرور للمستخدم '${user.username}'.`);
  console.log('🔒 تم إلغاء جميع الجلسات النشطة لضمان الأمان.');
  console.log('🚀 يمكنك الآن تسجيل الدخول عبر واجهة التطبيق بكلمة المرور الجديدة.');
  console.log('======================================================\n');
  process.exit(0);
}

main().catch((err) => {
  console.error('❌ فشلت عملية إعادة التعيين:', err);
  process.exit(1);
});
