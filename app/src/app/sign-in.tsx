import { useMutation } from '@tanstack/react-query';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { DEMO_LOGIN } from '../api/demo';
import { ApiError } from '../api/types';
import { Button, Card, ErrorBox, Screen } from '../components/ui';
import { useSession } from '../state/session';
import { colors, radius, space } from '../theme';

export default function SignInScreen() {
  const { api, session, signIn } = useSession();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');

  const submit = useMutation({
    mutationFn: () => (mode === 'login' ? api.login(email, password) : api.register(email, name, password)),
    onSuccess: signIn,
  });

  if (session) return <Redirect href="/" />;

  const fieldErrors = submit.error instanceof ApiError && Array.isArray(submit.error.details)
    ? Object.fromEntries((submit.error.details as { field: string; message: string }[]).map((d) => [d.field, d.message]))
    : {};

  return (
    <Screen>
      <View style={s.hero}>
        <Text style={s.logo}>Matchday</Text>
        <Text style={s.tagline}>Football, basketball and tennis odds with a bet slip, accumulators and a leaderboard. Play credits only.</Text>
      </View>
      <Card>
        <Text style={s.heading} accessibilityRole="header">{mode === 'login' ? 'Sign in' : 'Create account'}</Text>
        {mode === 'register' ? (
          <Field label="Name" value={name} onChange={setName} error={fieldErrors.name} autoComplete="name" />
        ) : null}
        <Field label="Email" value={email} onChange={setEmail} error={fieldErrors.email} keyboard="email-address" autoComplete="email" />
        <Field label="Password" value={password} onChange={setPassword} error={fieldErrors.password} secure autoComplete={mode === 'login' ? 'current-password' : 'new-password'} onSubmit={() => submit.mutate()} />
        {submit.isError && !Object.keys(fieldErrors).length ? <ErrorBox message={submit.error.message} /> : null}
        <Button label={mode === 'login' ? 'Sign in' : 'Create account'} onPress={() => submit.mutate()} loading={submit.isPending} disabled={!email || !password} />
        {api.mode === 'demo' && mode === 'login' ? (
          <Button
            label="Use the demo account"
            variant="secondary"
            onPress={() => {
              setEmail(DEMO_LOGIN.email);
              setPassword(DEMO_LOGIN.password);
            }}
          />
        ) : null}
        <Pressable onPress={() => { setMode(mode === 'login' ? 'register' : 'login'); submit.reset(); }} accessibilityRole="button">
          <Text style={s.switch}>{mode === 'login' ? 'New here? Create an account (1,000 free credits)' : 'Already have an account? Sign in'}</Text>
        </Pressable>
      </Card>
      <Text style={s.footer}>{api.mode === 'demo' ? 'Demo mode: runs fully in your browser.' : 'Connected to the Matchday API.'} No real money.</Text>
    </Screen>
  );
}

function Field(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  secure?: boolean;
  keyboard?: 'email-address';
  autoComplete?: 'email' | 'name' | 'current-password' | 'new-password';
  onSubmit?: () => void;
}) {
  return (
    <View style={{ gap: space(1) }}>
      <Text style={s.label}>{props.label}</Text>
      <TextInput
        value={props.value}
        onChangeText={props.onChange}
        secureTextEntry={props.secure}
        keyboardType={props.keyboard}
        autoCapitalize="none"
        autoComplete={props.autoComplete}
        onSubmitEditing={props.onSubmit}
        accessibilityLabel={props.label}
        style={[s.input, props.error ? { borderColor: colors.danger } : null]}
        placeholderTextColor={colors.muted}
      />
      {props.error ? <Text style={s.error}>{props.error}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  hero: { paddingVertical: space(8), gap: space(2) },
  logo: { color: colors.accent, fontSize: 40, fontWeight: '900', letterSpacing: -1 },
  tagline: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  heading: { color: colors.text, fontSize: 20, fontWeight: '800' },
  label: { color: colors.muted, fontWeight: '600', fontSize: 13 },
  input: { backgroundColor: colors.bg, color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: space(3), paddingVertical: space(3), fontSize: 16 },
  error: { color: colors.danger, fontSize: 12 },
  switch: { color: colors.info, textAlign: 'center', paddingVertical: space(2) },
  footer: { color: colors.muted, fontSize: 12, textAlign: 'center' },
});
