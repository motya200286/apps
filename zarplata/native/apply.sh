set -e
D=android/app/src/main/java/com/matvey/zp
mkdir -p $D
cp native/*.java $D/
python3 - <<'PY'
p='android/app/src/main/AndroidManifest.xml'
s=open(p,encoding='utf-8').read()
s=s.replace('<application','<uses-permission android:name="android.permission.RECEIVE_SMS"/>\n    <uses-permission android:name="android.permission.READ_SMS"/>\n    <application',1)
s=s.replace('</application>','    <receiver android:name="com.matvey.zp.SmsReceiver" android:exported="true" android:permission="android.permission.BROADCAST_SMS">\n            <intent-filter android:priority="999"><action android:name="android.provider.Telephony.SMS_RECEIVED"/></intent-filter>\n        </receiver>\n    </application>',1)
open(p,'w',encoding='utf-8').write(s)
PY
