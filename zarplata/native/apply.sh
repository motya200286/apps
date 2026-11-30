set -e
D=android/app/src/main/java/com/matvey/zp
mkdir -p $D
cp native/*.java $D/
python3 - <<'PY'
p='android/app/src/main/AndroidManifest.xml'
s=open(p,encoding='utf-8').read()
s=s.replace('<application','<uses-permission android:name="android.permission.RECEIVE_SMS"/>\n    <uses-permission android:name="android.permission.READ_SMS"/>\n    <application',1)
blk=('    <receiver android:name="com.matvey.zp.SmsReceiver" android:exported="true" android:permission="android.permission.BROADCAST_SMS">\n'
'            <intent-filter android:priority="999"><action android:name="android.provider.Telephony.SMS_RECEIVED"/></intent-filter>\n'
'        </receiver>\n'
'        <service android:name="com.matvey.zp.SberNotifService" android:exported="true" android:label="До зарплаты" android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE">\n'
'            <intent-filter><action android:name="android.service.notification.NotificationListenerService"/></intent-filter>\n'
'        </service>\n    </application>')
s=s.replace('</application>',blk,1)
open(p,'w',encoding='utf-8').write(s)
PY
